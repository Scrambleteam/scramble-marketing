import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { callerRedirect } from "@/lib/callers";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * PATCH /api/admin/callers/:callerId  { action: "resend" | "disable" | "enable" }
 * Admin only.
 *   resend   re-sends the invite, or a set-password email if they've signed in before
 *   disable  blocks sign-in at once and hands their unfinished prospects back to the pool
 *   enable   lets them sign in again
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ callerId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { callerId } = await params;
  if (!UUID_RE.test(callerId)) return NextResponse.json({ error: "Unknown caller" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const { data: caller } = await supabase.from("callers").select("id, email, status").eq("id", callerId).maybeSingle();
  if (!caller) return NextResponse.json({ error: "Unknown caller" }, { status: 404 });
  const action = String((await request.json().catch(() => ({}))).action ?? "");

  if (action === "resend") {
    if (caller.status === "disabled") return NextResponse.json({ error: "Turn their access back on first" }, { status: 400 });
    const { data: u } = await supabase.auth.admin.getUserById(callerId);
    const { error } = u.user?.last_sign_in_at
      ? await supabase.auth.resetPasswordForEmail(caller.email, { redirectTo: callerRedirect(request) })
      : await supabase.auth.admin.inviteUserByEmail(caller.email, { redirectTo: callerRedirect(request) });
    if (error) {
      console.error("[admin callers resend]", error.message);
      return NextResponse.json({ error: "Couldn't send the email. Try again in a minute." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, sent: u.user?.last_sign_in_at ? "password" : "invite" });
  }

  if (action === "disable") {
    const { error } = await supabase.auth.admin.updateUserById(callerId, { ban_duration: "876000h" });
    if (error) {
      console.error("[admin callers disable]", error.message);
      return NextResponse.json({ error: "Couldn't disable them. Try again." }, { status: 500 });
    }
    await supabase.from("callers").update({ status: "disabled" }).eq("id", callerId);
    await supabase
      .from("caller_prospects")
      .update({ assigned_caller_id: null })
      .eq("assigned_caller_id", callerId)
      .in("status", ["new", "no_answer", "callback"]);
    return NextResponse.json({ ok: true });
  }

  if (action === "enable") {
    const { error } = await supabase.auth.admin.updateUserById(callerId, { ban_duration: "none" });
    if (error) {
      console.error("[admin callers enable]", error.message);
      return NextResponse.json({ error: "Couldn't turn access back on. Try again." }, { status: 500 });
    }
    await supabase.from("callers").update({ status: "active" }).eq("id", callerId);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
