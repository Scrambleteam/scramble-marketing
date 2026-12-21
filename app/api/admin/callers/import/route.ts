import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { dateFrom, mapHeaders, normaliseDomain, normalisePhone, parseCsv, tierFrom, tpsFrom } from "@/lib/callers";
import { tierFromScore } from "@/lib/caller-prep";

export const maxDuration = 60;

// Shared hosts that many different businesses use: never dedupe on these
const SHARED_HOSTS = /(^|\.)(facebook\.com|instagram\.com|google\.com|g\.page|business\.site|linktr\.ee|yell\.com|checkatrade\.com|mybuilder\.com|ratedpeople\.com|trustatrader\.com|twitter\.com|x\.com|linkedin\.com|tiktok\.com|youtube\.com)$/;

const OPEN = ["new", "no_answer", "callback"];

/**
 * POST /api/admin/callers/import
 * Admin only.
 *   { csv: string, assign: "split" | "<callerId>" | "none" }  import a Client Scout CSV
 *   { assignUnassigned: true }                                 split the unassigned pool between callers
 *
 * Reads the 21-column Client Scout export (plus optional tier, tps_status,
 * ctps_status, tps_checked_at) and the older short headings. Dedupes on phone
 * number and website, within the file and against everything already imported.
 * Businesses already in the system are never re-added or re-assigned; their
 * empty details (scores, tier, fit reason, notes...) are filled in, and a
 * TPS/CTPS "listed" in the file always wins. Listed numbers are stored as
 * do-not-call. "split" gives each new business to whichever active caller has
 * the shortest list, best tiers first.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const supabase = createAdminSupabaseClient();

  const { data: callers } = await supabase.from("callers").select("id, name").neq("status", "disabled");
  const { data: openRows } = await supabase.from("caller_prospects").select("assigned_caller_id").in("status", OPEN).not("assigned_caller_id", "is", null).limit(20000);
  const load = new Map<string, number>((callers ?? []).map((c) => [c.id, 0]));
  for (const r of openRows ?? []) if (load.has(r.assigned_caller_id)) load.set(r.assigned_caller_id, (load.get(r.assigned_caller_id) ?? 0) + 1);
  const names = new Map((callers ?? []).map((c) => [c.id, c.name]));
  const assigned: Record<string, number> = {};
  const nextCaller = () => {
    let best: string | null = null;
    for (const [id, n] of load) if (best === null || n < (load.get(best) ?? 0)) best = id;
    if (best) {
      load.set(best, (load.get(best) ?? 0) + 1);
      assigned[names.get(best) ?? best] = (assigned[names.get(best) ?? best] ?? 0) + 1;
    }
    return best;
  };

  // Hand out the unassigned pool
  if (body.assignUnassigned) {
    if (!load.size) return NextResponse.json({ error: "Invite a caller first" }, { status: 400 });
    const { data: pool } = await supabase
      .from("caller_prospects")
      .select("id")
      .is("assigned_caller_id", null)
      .in("status", OPEN)
      .order("score", { ascending: false, nullsFirst: false })
      .limit(5000);
    for (const p of pool ?? []) await supabase.from("caller_prospects").update({ assigned_caller_id: nextCaller() }).eq("id", p.id);
    return NextResponse.json({ ok: true, assigned });
  }

  const csv = typeof body.csv === "string" ? body.csv : "";
  if (!csv.trim()) return NextResponse.json({ error: "Choose a CSV file" }, { status: 400 });
  if (csv.length > 5_000_000) return NextResponse.json({ error: "That file is too big (5 MB max)" }, { status: 400 });
  const assign = String(body.assign ?? "split");
  if (assign !== "split" && assign !== "none" && !load.has(assign)) return NextResponse.json({ error: "Unknown caller" }, { status: 400 });
  if (assign === "split" && !load.size) return NextResponse.json({ error: "Invite a caller first, or import without assigning" }, { status: 400 });

  const rows = parseCsv(csv);
  if (rows.length < 2) return NextResponse.json({ error: "The file has no rows" }, { status: 400 });
  const cols = mapHeaders(rows[0]);
  if (cols.business_name === undefined || cols.phone === undefined)
    return NextResponse.json({ error: "The file needs at least a Business and a Phone column" }, { status: 400 });

  const get = (r: string[], k: string) => (cols[k] === undefined ? "" : (r[cols[k]] ?? "").trim());
  const int = (r: string[], k: string) => {
    const n = Number.parseInt(get(r, k), 10);
    return Number.isFinite(n) ? n : null;
  };
  const text = (r: string[], k: string, max: number) => get(r, k).slice(0, max) || null;

  const seenPhones = new Set<string>();
  const seenDomains = new Set<string>();
  const candidates: Row[] = [];
  let noPhone = 0;
  let dupInFile = 0;
  for (const r of rows.slice(1)) {
    const business = get(r, "business_name").slice(0, 200);
    const phoneNorm = normalisePhone(get(r, "phone"));
    if (!business || !phoneNorm) {
      noPhone++;
      continue;
    }
    let domain = normaliseDomain(get(r, "website"));
    if (domain && SHARED_HOSTS.test(domain)) domain = null;
    if (seenPhones.has(phoneNorm) || (domain && seenDomains.has(domain))) {
      dupInFile++;
      continue;
    }
    seenPhones.add(phoneNorm);
    if (domain) seenDomains.add(domain);

    const score = int(r, "score");
    // Older files have one TPS column for both registers
    const legacy = cols.tps !== undefined ? tpsFrom(get(r, "tps")) : "unchecked";
    const tps = cols.tps_status !== undefined ? tpsFrom(get(r, "tps_status")) : legacy;
    const ctps = cols.ctps_status !== undefined ? tpsFrom(get(r, "ctps_status")) : legacy;
    const checkedAt = dateFrom(get(r, "tps_checked_at"));
    const listed = tps === "listed" || ctps === "listed";
    candidates.push({
      business_name: business,
      contact_name: text(r, "contact_name", 120),
      town: text(r, "town", 120),
      category: text(r, "category", 120),
      score,
      score_seo: int(r, "score_seo"),
      score_content: int(r, "score_content"),
      score_outreach: int(r, "score_outreach"),
      score_ads: int(r, "score_ads"),
      tier: tierFrom(get(r, "tier")) ?? tierFromScore(score),
      phone: get(r, "phone").slice(0, 40),
      phone_norm: phoneNorm,
      email: text(r, "email", 200),
      website: text(r, "website", 300),
      domain,
      google_profile_url: text(r, "google_profile_url", 500),
      address: text(r, "address", 300),
      legal_form: text(r, "legal_form", 80),
      pecr_flag: text(r, "pecr_flag", 120),
      fit_reason: text(r, "fit_reason", 600),
      evidence_notes: text(r, "evidence_notes", 1500),
      date_checked: text(r, "date_checked", 40),
      hook: text(r, "hook", 300),
      tps_status: tps,
      ctps_status: ctps,
      tps_checked_at: checkedAt,
      status: listed ? "dnc" : "new",
      dnc_reason: listed ? "On TPS/CTPS (from import)" : null,
    });
  }

  // Businesses already in the system (previously called, booked, DNC...)
  const byPhone = new Map<string, Existing>();
  const byDomain = new Map<string, Existing>();
  const cols_ = "id, phone_norm, domain, " + ENRICH.join(", ") + ", tps_status, ctps_status, tps_checked_at";
  const phones = candidates.map((c) => c.phone_norm);
  const domains = candidates.map((c) => c.domain).filter((d): d is string => !!d);
  for (let i = 0; i < phones.length; i += 300) {
    const { data } = await supabase.from("caller_prospects").select(cols_).in("phone_norm", phones.slice(i, i + 300));
    for (const d of (data ?? []) as unknown as Existing[]) {
      if (d.phone_norm) byPhone.set(d.phone_norm, d);
    }
  }
  for (let i = 0; i < domains.length; i += 300) {
    const { data } = await supabase.from("caller_prospects").select(cols_).in("domain", domains.slice(i, i + 300));
    for (const d of (data ?? []) as unknown as Existing[]) {
      if (d.domain) byDomain.set(d.domain, d);
    }
  }

  const fresh: Row[] = [];
  let updatedExisting = 0;
  let unchangedExisting = 0;
  for (const c of candidates) {
    const match = byPhone.get(c.phone_norm) ?? (c.domain ? byDomain.get(c.domain) : undefined);
    if (!match) {
      fresh.push(c);
      continue;
    }
    // Fill in what's missing; never touch assignment, call status or history
    const patch: Record<string, unknown> = {};
    for (const k of ENRICH) if ((match[k] === null || match[k] === undefined) && c[k] !== null && c[k] !== undefined) patch[k] = c[k];
    if (c.tps_status === "listed" && match.tps_status !== "listed") patch.tps_status = "listed";
    if (c.ctps_status === "listed" && match.ctps_status !== "listed") patch.ctps_status = "listed";
    const newerCheck = c.tps_checked_at && (!match.tps_checked_at || c.tps_checked_at > match.tps_checked_at);
    if (newerCheck && c.tps_status === "clear" && c.ctps_status === "clear" && match.tps_status !== "listed" && match.ctps_status !== "listed")
      Object.assign(patch, { tps_status: "clear", ctps_status: "clear", tps_checked_at: c.tps_checked_at });
    if (!Object.keys(patch).length) {
      unchangedExisting++;
      continue;
    }
    patch.updated_at = new Date().toISOString();
    const { error } = await supabase.from("caller_prospects").update(patch).eq("id", match.id);
    if (error) console.error("[admin callers import] update", match.id, error.message);
    else updatedExisting++;
  }

  // Best tiers and scores first, so the split shares out the strongest leads evenly
  fresh.sort((a, b) => (TIER_RANK[String(a.tier ?? "")] ?? 3) - (TIER_RANK[String(b.tier ?? "")] ?? 3) || Number(b.score ?? -1) - Number(a.score ?? -1));
  const batch = `import-${new Date().toISOString()}`;
  const toInsert = fresh.map((c) => ({
    ...c,
    import_batch: batch,
    assigned_caller_id: c.status === "dnc" || assign === "none" ? null : assign === "split" ? nextCaller() : assign,
  }));
  if (assign !== "split" && assign !== "none") assigned[names.get(assign) ?? assign] = toInsert.filter((c) => c.assigned_caller_id).length;

  let added = 0;
  for (let i = 0; i < toInsert.length; i += 500) {
    const { error, count } = await supabase.from("caller_prospects").insert(toInsert.slice(i, i + 500), { count: "exact" });
    if (error) {
      console.error("[admin callers import]", error);
      return NextResponse.json({ error: `Stopped after ${added} rows: ${error.message}` }, { status: 500 });
    }
    added += count ?? 0;
  }

  return NextResponse.json({
    ok: true,
    added,
    listed: fresh.filter((c) => c.status === "dnc").length,
    updatedExisting,
    alreadyKnown: unchangedExisting,
    duplicatesInFile: dupInFile,
    missingPhoneOrName: noPhone,
    assigned,
  });
}

const TIER_RANK: Record<string, number> = { A: 0, B: 1, C: 2 };

// Details that a later import may fill in on an existing business
const ENRICH = [
  "contact_name",
  "town",
  "category",
  "score",
  "score_seo",
  "score_content",
  "score_outreach",
  "score_ads",
  "tier",
  "email",
  "website",
  "google_profile_url",
  "address",
  "legal_form",
  "pecr_flag",
  "fit_reason",
  "evidence_notes",
  "date_checked",
  "hook",
] as const;

type Row = {
  business_name: string;
  phone: string;
  phone_norm: string;
  domain: string | null;
  tps_status: "unchecked" | "clear" | "listed";
  ctps_status: "unchecked" | "clear" | "listed";
  tps_checked_at: string | null;
  status: string;
  dnc_reason: string | null;
} & { [K in (typeof ENRICH)[number]]: string | number | null };

type Existing = {
  id: string;
  phone_norm: string | null;
  domain: string | null;
  tps_status: string;
  ctps_status: string;
  tps_checked_at: string | null;
} & { [K in (typeof ENRICH)[number]]: string | number | null };
