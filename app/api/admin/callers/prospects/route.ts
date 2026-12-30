import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TPS_RECHECK_DAYS, screeningOf, type RegisterStatus } from "@/lib/caller-prep";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const PAGE = 50;
const COLUMNS =
  "id, business_name, town, category, phone, website, score, tier, tps_status, ctps_status, tps_checked_at, status, callback_at, assigned_caller_id, last_called_at, callers(name)";

/** The list filters, shared by the page view and "Select all" */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters<Q extends { eq: any; is: any; or: any; neq: any; in: any; gte: any }>(query: Q, q: URLSearchParams, cutoff: string): Q {
  const tier = q.get("tier");
  if (tier === "A" || tier === "B" || tier === "C") query = query.eq("tier", tier);
  else if (tier === "none") query = query.is("tier", null);

  const screen = q.get("screen");
  if (screen === "listed") query = query.or("tps_status.eq.listed,ctps_status.eq.listed");
  else if (screen === "clear")
    query = query.eq("tps_status", "clear").eq("ctps_status", "clear").gte("tps_checked_at", cutoff);
  else if (screen === "needs")
    query = query
      .neq("tps_status", "listed")
      .neq("ctps_status", "listed")
      .or(`tps_status.eq.unchecked,ctps_status.eq.unchecked,tps_checked_at.is.null,tps_checked_at.lt.${cutoff}`);

  if ((q.get("status") ?? "open") === "open") query = query.in("status", ["new", "no_answer", "callback"]);

  const caller = q.get("caller");
  if (caller === "unassigned") query = query.is("assigned_caller_id", null);
  else if (caller && UUID_RE.test(caller)) query = query.eq("assigned_caller_id", caller);

  const search = (q.get("q") ?? "").trim().replace(/[%,()*]/g, " ").slice(0, 60);
  if (search) query = query.or(`business_name.ilike.%${search}%,town.ilike.%${search}%,phone.ilike.%${search}%`);
  return query;
}

/**
 * GET /api/admin/callers/prospects
 *   ?tier=A|B|C|none  ?screen=needs (unchecked or over 28 days) | clear | listed
 *   ?status=open (default) | all  ?caller=<id>|unassigned  ?q=search  ?page=0
 *   ?idsOnly=1  every matching id (up to 5000), for "Select all"
 * Admin only. INTERNAL. Tier A -> B -> C, then highest score first.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const q = new URL(request.url).searchParams;
  const supabase = createAdminSupabaseClient();
  const cutoff = new Date(Date.now() - TPS_RECHECK_DAYS * 86_400_000).toISOString();
  const page = Math.max(0, Number.parseInt(q.get("page") ?? "0", 10) || 0);

  let query = supabase.from("caller_prospects").select(COLUMNS, { count: "exact" });
  query = applyFilters(query, q, cutoff);

  // "Select all" for the current filter: every matching id, not just this page
  if (q.get("idsOnly") === "1") {
    const ids = await applyFilters(supabase.from("caller_prospects").select("id"), q, cutoff).limit(5000);
    if (ids.error) {
      console.error("[admin prospects ids]", ids.error);
      return NextResponse.json({ error: "Failed to load" }, { status: 500 });
    }
    return NextResponse.json({ ids: (ids.data ?? []).map((r: { id: string }) => r.id) });
  }

  const { data, error, count } = await query
    .order("tier", { ascending: true, nullsFirst: false })
    .order("score", { ascending: false, nullsFirst: false })
    .order("business_name")
    .range(page * PAGE, page * PAGE + PAGE - 1);
  if (error) {
    console.error("[admin prospects GET]", error);
    return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  }
  const now = Date.now();
  return NextResponse.json({
    prospects: (data ?? []).map((p) => ({
      ...p,
      screening: screeningOf(p as { tps_status: RegisterStatus; ctps_status: RegisterStatus; tps_checked_at: string | null }, now),
    })),
    total: count ?? 0,
    pageSize: PAGE,
  });
}

/**
 * PATCH /api/admin/callers/prospects  { ids: string[], action: "tps_clear" | "tps_listed" }
 * Admin only.
 *   tps_clear   both registers clear, screened now (tps_checked_at = now())
 *   tps_listed  listed: becomes Do Not Call for every caller
 * Clearing never revives a business already listed on TPS or CTPS.
 */
export async function PATCH(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string" && UUID_RE.test(x)) : [];
  if (!ids.length || ids.length > 500) return NextResponse.json({ error: "Select up to 500 businesses" }, { status: 400 });
  const nowIso = new Date().toISOString();
  const supabase = createAdminSupabaseClient();

  if (body.action === "tps_clear") {
    const { data, error } = await supabase
      .from("caller_prospects")
      .update({ tps_status: "clear", ctps_status: "clear", tps_checked_at: nowIso, updated_at: nowIso })
      .in("id", ids)
      .neq("tps_status", "listed")
      .neq("ctps_status", "listed")
      .select("id");
    if (error) {
      console.error("[admin prospects tps_clear]", error);
      return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, updated: data?.length ?? 0, skippedListed: ids.length - (data?.length ?? 0) });
  }

  if (body.action === "tps_listed") {
    const { data, error } = await supabase
      .from("caller_prospects")
      .update({ tps_status: "listed", tps_checked_at: nowIso, dnc_reason: `On TPS/CTPS (marked by ${admin.email})`, updated_at: nowIso })
      .in("id", ids)
      .select("id");
    if (error) {
      console.error("[admin prospects tps_listed]", error);
      return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, updated: data?.length ?? 0 });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
