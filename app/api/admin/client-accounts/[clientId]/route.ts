import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { deleteClient, deletePreview, logClientAction, setLoginBanned } from "@/lib/client-accounts";
import { ACCEPT_INVITE_URL } from "@/lib/invite-links";

const UUID_RE = /^[0-9a-f-]{36}$/i;
type Ctx = { params: Promise<{ clientId: string }> };

/** GET /api/admin/client-accounts/[clientId]  Admin only. What a delete would remove and keep */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { clientId } = await params;
  if (!UUID_RE.test(clientId)) return NextResponse.json({ error: "Unknown client" }, { status: 400 });
  const preview = await deletePreview(clientId);
  if (!preview) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  return NextResponse.json(preview);
}

/**
 * PATCH /api/admin/client-accounts/[clientId]  Admin only.
 *   { action: "pause" }   keep all data; suspend the portal login; jobs and agents skip them
 *   { action: "resume" }  undo the pause
 *   { action: "invite" }  email the client a portal invite (only when asked; never automatic)
 */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { clientId } = await params;
  if (!UUID_RE.test(clientId)) return NextResponse.json({ error: "Unknown client" }, { status: 400 });
  const body = await request.json().catch(() => ({}));
  const actor = admin.email ?? "admin";
  const supabase = createAdminSupabaseClient();

  const { data: c } = await supabase
    .from("scramble_users")
    .select("id, company_name, email, auth_user_id, client_accounts(status)")
    .eq("id", clientId)
    .maybeSingle();
  if (!c) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const acct = (Array.isArray(c.client_accounts) ? c.client_accounts[0] : c.client_accounts) as { status: string } | null;
  const paused = acct?.status === "paused";
  const now = new Date().toISOString();

  if (body.action === "pause" || body.action === "resume") {
    const pause = body.action === "pause";
    if (pause === paused) return NextResponse.json({ ok: true, unchanged: true });
    const { error } = await supabase.from("client_accounts").upsert(
      { scramble_user_id: c.id, status: pause ? "paused" : "active", paused_at: pause ? now : null, paused_by: pause ? actor : null, updated_at: now },
      { onConflict: "scramble_user_id" }
    );
    if (error) {
      console.error("[admin client-accounts pause]", error);
      return NextResponse.json({ error: "Couldn't save that" }, { status: 500 });
    }
    const ban = await setLoginBanned(supabase, c.auth_user_id, pause);
    await logClientAction(supabase, { clientId: c.id, businessName: c.company_name, action: pause ? "paused" : "resumed", actor, detail: { login_updated: ban.ok } });
    if (!ban.ok)
      return NextResponse.json(
        { ok: true, warning: pause ? "Paused, but their portal login couldn't be suspended. The portal still refuses them." : "Resumed, but their portal login couldn't be restored. Try Resume again." },
        { status: 200 }
      );
    return NextResponse.json({ ok: true });
  }

  if (body.action === "invite") {
    if (paused) return NextResponse.json({ error: "Resume this client before inviting them" }, { status: 409 });
    // Already has a login: only re-send if they never accepted the first invite
    if (c.auth_user_id) {
      const { data: existing } = await supabase.auth.admin.getUserById(c.auth_user_id);
      if (existing?.user?.last_sign_in_at || existing?.user?.email_confirmed_at)
        return NextResponse.json({ error: "This client has already set up their login. They can use “Forgot password” on the sign-in page." }, { status: 409 });
    }
    const { data, error } = await supabase.auth.admin.inviteUserByEmail(c.email, { redirectTo: ACCEPT_INVITE_URL });
    if (error || !data.user) {
      console.error("[admin client-accounts invite]", error?.message);
      const taken = /already|registered|exists/i.test(error?.message ?? "");
      return NextResponse.json({ error: taken ? "That email already has a login on the platform" : "Couldn't send the invite" }, { status: taken ? 409 : 500 });
    }
    await Promise.all([
      c.auth_user_id === data.user.id ? null : supabase.from("scramble_users").update({ auth_user_id: data.user.id, updated_at: now }).eq("id", c.id),
      supabase.from("client_accounts").upsert({ scramble_user_id: c.id, invited_at: now, invited_by: actor, updated_at: now }, { onConflict: "scramble_user_id" }),
    ]);
    await logClientAction(supabase, { clientId: c.id, businessName: c.company_name, action: "invited", actor, detail: c.auth_user_id ? { resent: true } : undefined });
    return NextResponse.json({ ok: true, resent: !!c.auth_user_id });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

/** DELETE /api/admin/client-accounts/[clientId]  { confirmName }  Admin only. Permanent. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { clientId } = await params;
  if (!UUID_RE.test(clientId)) return NextResponse.json({ error: "Unknown client" }, { status: 400 });
  const body = await request.json().catch(() => ({}));
  const result = await deleteClient(clientId, String(body.confirmName ?? ""), admin.email ?? "admin");
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
