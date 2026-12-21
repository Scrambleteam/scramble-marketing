import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { unauthorizedResponse } from "@/lib/api-auth";
import { getCallerUser, londonMidnight } from "@/lib/callers";
import { TIER_ORDER, screeningOf, type RegisterStatus } from "@/lib/caller-prep";

const PROSPECT_COLUMNS =
  "id, business_name, contact_name, town, category, score, tier, score_seo, score_content, score_outreach, score_ads, fit_reason, evidence_notes, phone, website, hook, tps_status, ctps_status, tps_checked_at, status, callback_at, last_called_at, call_count";

/**
 * GET /api/caller/me
 * Cold callers only. The caller's own call list, today's tally and earnings.
 * Never returns anything about clients, other callers or the calendar.
 */
export async function GET(request: NextRequest) {
  const caller = await getCallerUser(request);
  if (!caller) return unauthorizedResponse("Caller access required");
  const supabase = createAdminSupabaseClient();

  // First sign-in after accepting the invite
  if (caller.status === "invited") await supabase.from("callers").update({ status: "active" }).eq("id", caller.id);

  const since = new Date(londonMidnight()).toISOString();
  const [prospects, today, commissions] = await Promise.all([
    supabase
      .from("caller_prospects")
      .select(PROSPECT_COLUMNS)
      .eq("assigned_caller_id", caller.id)
      .in("status", ["new", "no_answer", "callback"])
      .neq("tps_status", "listed")
      .neq("ctps_status", "listed")
      .limit(500),
    supabase.from("call_logs").select("outcome").eq("caller_id", caller.id).gte("created_at", since),
    supabase.from("caller_commissions").select("amount_pence, status, attribution_ends_at").eq("caller_id", caller.id).neq("status", "void"),
  ]);
  if (prospects.error || today.error || commissions.error) {
    console.error("[caller me]", prospects.error || today.error || commissions.error);
    return NextResponse.json({ error: "Couldn't load your list" }, { status: 500 });
  }

  // Callbacks that are due now stay pinned at the top; then Tier A -> B -> C,
  // highest score_total first; untiered last
  const now = Date.now();
  const due = (p: { status: string; callback_at: string | null }) =>
    p.status === "callback" && !!p.callback_at && Date.parse(p.callback_at) <= now + 30 * 60_000;
  const list = (prospects.data ?? [])
    .map((p) => ({ ...p, screening: screeningOf(p as { tps_status: RegisterStatus; ctps_status: RegisterStatus; tps_checked_at: string | null }, now) }))
    .sort(
      (a, b) =>
        Number(due(b)) - Number(due(a)) ||
        (TIER_ORDER[a.tier ?? ""] ?? 3) - (TIER_ORDER[b.tier ?? ""] ?? 3) ||
        (b.score ?? -1) - (a.score ?? -1) ||
        a.business_name.localeCompare(b.business_name)
    );

  let pending = 0;
  let earned = 0;
  for (const c of commissions.data ?? []) {
    if (c.status === "earned") earned += c.amount_pence;
    else if (Date.parse(c.attribution_ends_at) > now) pending += c.amount_pence;
  }

  return NextResponse.json({
    caller: { name: caller.name },
    prospects: list,
    today: { calls: today.data?.length ?? 0, bookings: (today.data ?? []).filter((l) => l.outcome === "booked").length },
    earnings: { pendingPence: pending, earnedPence: earned },
  });
}
