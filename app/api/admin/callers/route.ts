import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { isAdminEmail } from "@/lib/admin";
import { callerRedirect } from "@/lib/callers";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * GET /api/admin/callers
 * Admin only. INTERNAL. Callers with their stats, commissions, bookings,
 * recent call activity, prospect counts and the discovery-call windows.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const supabase = createAdminSupabaseClient();

  const [callers, logs, commissions, prospects, windows, bookings, activity] = await Promise.all([
    supabase.from("callers").select("id, name, email, status, created_at").order("created_at"),
    supabase.from("call_logs").select("caller_id, outcome, created_at").limit(20000),
    supabase
      .from("caller_commissions")
      .select("id, caller_id, amount_pence, status, attribution_ends_at, cleared_at, scramble_user_id, created_at, caller_prospects(business_name), scramble_users(company_name)")
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("caller_prospects").select("assigned_caller_id, status").limit(20000),
    supabase.from("discovery_windows").select("id, owner, weekday, start_time, end_time").order("owner").order("weekday").order("start_time"),
    supabase
      .from("discovery_bookings")
      .select("id, owner, slot_start, status, gcal_event_id, callers(name), caller_prospects(business_name, contact_name, phone)")
      .eq("status", "booked")
      .gte("slot_start", new Date(Date.now() - 86_400_000).toISOString())
      .order("slot_start")
      .limit(100),
    supabase
      .from("call_logs")
      .select("id, outcome, created_at, callback_at, note, callers(name), caller_prospects(business_name)")
      .order("created_at", { ascending: false })
      .limit(60),
  ]);
  const err = callers.error || logs.error || commissions.error || prospects.error || windows.error || bookings.error || activity.error;
  if (err) {
    console.error("[admin callers GET]", err);
    return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  }

  const now = Date.now();
  const withStats = await Promise.all(
    (callers.data ?? []).map(async (c) => {
      const mine = (logs.data ?? []).filter((l) => l.caller_id === c.id);
      const bookingsCount = mine.filter((l) => l.outcome === "booked").length;
      const comm = (commissions.data ?? []).filter((x) => x.caller_id === c.id);
      const open = (prospects.data ?? []).filter((p) => p.assigned_caller_id === c.id && ["new", "no_answer", "callback"].includes(p.status)).length;
      const { data: u } = await supabase.auth.admin.getUserById(c.id);
      return {
        ...c,
        lastSignInAt: u.user?.last_sign_in_at ?? null,
        stats: {
          calls: mine.length,
          bookings: bookingsCount,
          conversion: mine.length ? Math.round((bookingsCount / mine.length) * 1000) / 10 : 0,
          openProspects: open,
          pendingPence: comm.filter((x) => x.status === "pending" && Date.parse(x.attribution_ends_at) > now).reduce((s, x) => s + x.amount_pence, 0),
          earnedPence: comm.filter((x) => x.status === "earned").reduce((s, x) => s + x.amount_pence, 0),
        },
      };
    })
  );

  const counts: Record<string, number> = {};
  let unassigned = 0;
  for (const p of prospects.data ?? []) {
    counts[p.status] = (counts[p.status] ?? 0) + 1;
    if (!p.assigned_caller_id && ["new", "no_answer", "callback"].includes(p.status)) unassigned++;
  }

  return NextResponse.json({
    callers: withStats,
    commissions: commissions.data ?? [],
    bookings: bookings.data ?? [],
    activity: activity.data ?? [],
    windows: windows.data ?? [],
    prospects: { counts, unassigned, total: prospects.data?.length ?? 0 },
  });
}

/**
 * POST /api/admin/callers  { name, email }
 * Admin only. Invites a caller: Supabase sends the invite email, the account
 * gets app_metadata.role = "caller" (server-only, callers can't change it),
 * and a callers row is created. They choose their password from the email.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");

  const body = await request.json().catch(() => ({}));
  const name = String(body.name ?? "").trim().slice(0, 80);
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!name) return NextResponse.json({ error: "Add their name" }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "That email doesn't look right" }, { status: 400 });
  if (isAdminEmail(email)) return NextResponse.json({ error: "That's the team's own login" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, {
    redirectTo: callerRedirect(request),
    data: { name },
  });
  if (error || !data.user) {
    const taken = /already|registered|exists/i.test(error?.message ?? "");
    console.error("[admin callers invite]", error?.message);
    return NextResponse.json(
      { error: taken ? "That email already has a Scramble login. Use a different email for the caller." : "Couldn't send the invite. Try again." },
      { status: taken ? 409 : 500 }
    );
  }

  const { error: roleError } = await supabase.auth.admin.updateUserById(data.user.id, { app_metadata: { role: "caller" } });
  const { error: rowError } = await supabase
    .from("callers")
    .insert({ id: data.user.id, name, email, status: "invited", created_by: admin.email });
  if (roleError || rowError) {
    console.error("[admin callers invite] setup", roleError?.message, rowError?.message);
    // Don't leave a half-made account that could sign in without the caller role
    await supabase.auth.admin.deleteUser(data.user.id);
    return NextResponse.json({ error: "Couldn't set up the caller. Try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: data.user.id });
}
