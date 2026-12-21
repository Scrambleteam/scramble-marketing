import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { mapHeaders, normaliseDomain, normalisePhone, parseCsv, tpsFrom } from "@/lib/callers";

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
 * Dedupes on phone number and website (within the file and against everything
 * already imported, so businesses that were called before or flagged DNC are
 * skipped). Numbers marked as TPS/CTPS-listed are stored as do-not-call.
 * "split" gives each new business to whichever active caller has the shortest list.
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
  const seenPhones = new Set<string>();
  const seenDomains = new Set<string>();
  const candidates = [];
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
    const score = Number.parseInt(get(r, "score"), 10);
    const tps = tpsFrom(get(r, "tps"));
    candidates.push({
      business_name: business,
      contact_name: get(r, "contact_name").slice(0, 120) || null,
      town: get(r, "town").slice(0, 120) || null,
      score: Number.isFinite(score) ? score : null,
      phone: get(r, "phone").slice(0, 40),
      phone_norm: phoneNorm,
      website: get(r, "website").slice(0, 300) || null,
      domain,
      hook: get(r, "hook").slice(0, 300) || null,
      tps_status: tps,
      status: tps === "listed" ? "dnc" : "new",
      dnc_reason: tps === "listed" ? "On TPS/CTPS (from import)" : null,
    });
  }

  // Skip anything already in the system (previously called, booked, DNC...)
  const existingPhones = new Set<string>();
  const existingDomains = new Set<string>();
  const phones = candidates.map((c) => c.phone_norm);
  const domains = candidates.map((c) => c.domain).filter((d): d is string => !!d);
  for (let i = 0; i < phones.length; i += 300) {
    const { data } = await supabase.from("caller_prospects").select("phone_norm").in("phone_norm", phones.slice(i, i + 300));
    for (const d of data ?? []) existingPhones.add(d.phone_norm);
  }
  for (let i = 0; i < domains.length; i += 300) {
    const { data } = await supabase.from("caller_prospects").select("domain").in("domain", domains.slice(i, i + 300));
    for (const d of data ?? []) existingDomains.add(d.domain);
  }
  const fresh = candidates.filter((c) => !existingPhones.has(c.phone_norm) && !(c.domain && existingDomains.has(c.domain)));
  const alreadyKnown = candidates.length - fresh.length;

  // Best scores first, so the split shares out the strongest leads evenly
  fresh.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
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
    alreadyKnown,
    duplicatesInFile: dupInFile,
    missingPhoneOrName: noPhone,
    assigned,
  });
}
