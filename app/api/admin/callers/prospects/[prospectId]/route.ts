import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { screeningOf, type RegisterStatus } from "@/lib/caller-prep";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const COLUMNS =
  "id, created_at, business_name, contact_name, town, category, address, phone, email, website, google_profile_url, legal_form, pecr_flag, score, tier, score_seo, score_content, score_outreach, score_ads, fit_reason, evidence_notes, hook, date_checked, tps_status, ctps_status, tps_checked_at, status, callback_at, last_called_at, call_count, dnc_reason, assigned_caller_id, import_batch, callers(name, status)";

/**
 * GET /api/admin/callers/prospects/:prospectId
 * Admin only. INTERNAL. One prospect in full: Client Scout detail, TPS/CTPS
 * screening, call history (credited to whoever made each call), bookings,
 * commission and every move between callers.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ prospectId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { prospectId } = await params;
  if (!UUID_RE.test(prospectId)) return NextResponse.json({ error: "Unknown prospect" }, { status: 400 });
  const supabase = createAdminSupabaseClient();

  const [prospect, calls, bookings, commission, moves] = await Promise.all([
    supabase.from("caller_prospects").select(COLUMNS).eq("id", prospectId).maybeSingle(),
    supabase.from("call_logs").select("id, created_at, outcome, callback_at, note, callers(name)").eq("prospect_id", prospectId).order("created_at", { ascending: false }).limit(200),
    supabase.from("discovery_bookings").select("id, owner, slot_start, status, callers(name)").eq("prospect_id", prospectId).order("slot_start", { ascending: false }),
    supabase.from("caller_commissions").select("id, status, amount_pence, attribution_ends_at, callers(name)").eq("prospect_id", prospectId).maybeSingle(),
    supabase.from("caller_prospect_moves").select("id, created_at, kind, from_caller_name, to_caller_name, had_callback, moved_by").eq("prospect_id", prospectId).order("created_at", { ascending: false }).limit(50),
  ]);
  const err = prospect.error || calls.error || bookings.error || commission.error;
  if (err) {
    console.error("[admin prospect GET]", err);
    return NextResponse.json({ error: "Couldn’t load that prospect" }, { status: 500 });
  }
  if (!prospect.data) return NextResponse.json({ error: "Unknown prospect" }, { status: 404 });
  // The move log arrives with migration 037; until then, just no history
  if (moves.error) console.warn("[admin prospect moves]", moves.error.message);

  const p = prospect.data;
  return NextResponse.json({
    prospect: {
      ...p,
      screening: screeningOf(p as { tps_status: RegisterStatus; ctps_status: RegisterStatus; tps_checked_at: string | null }, Date.now()),
    },
    calls: calls.data ?? [],
    bookings: bookings.data ?? [],
    commission: commission.data ?? null,
    moves: moves.error ? [] : moves.data ?? [],
  });
}
