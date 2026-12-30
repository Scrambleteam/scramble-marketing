import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { isAdminEmail } from "@/lib/admin";
import { ACCEPT_INVITE_URL } from "@/lib/invite-links";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COOL_DOWN_MS = 5 * 60 * 1000;
// Same answer whether or not the email has an account, so nobody can probe for accounts
const OK = () => NextResponse.json({ ok: true });

/**
 * POST /api/auth/request-invite  { email }   Public.
 * For someone whose invite link expired or was already used. Only acts for an
 * existing client or cold-caller login the team set up: re-sends the invite
 * if they never accepted it, otherwise a set-password link. Never creates a
 * login. Skips paused clients, disabled callers and admins. One email per
 * address every 5 minutes.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email) || isAdminEmail(email)) return OK();

  const supabase = createAdminSupabaseClient();
  const exact = email.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const [{ data: client }, { data: caller }] = await Promise.all([
    supabase.from("scramble_users").select("id, auth_user_id, client_accounts(status)").ilike("email", exact).limit(1).maybeSingle(),
    supabase.from("callers").select("id, status").ilike("email", exact).limit(1).maybeSingle(),
  ]);

  let authUserId: string | null = null;
  if (client?.auth_user_id) {
    const acct = (Array.isArray(client.client_accounts) ? client.client_accounts[0] : client.client_accounts) as { status?: string } | null;
    if (acct?.status === "paused") return OK();
    authUserId = client.auth_user_id;
  } else if (caller && caller.status !== "disabled") {
    authUserId = caller.id;
  }
  if (!authUserId) return OK();

  const { data: found } = await supabase.auth.admin.getUserById(authUserId);
  const u = found?.user;
  if (!u || u.email?.toLowerCase() !== email) return OK();
  const banned = !!u.banned_until && new Date(u.banned_until).getTime() > Date.now();
  if (banned) return OK();
  const lastSent = Math.max(...[u.invited_at, u.recovery_sent_at, u.confirmation_sent_at].map((d) => (d ? new Date(d).getTime() : 0)));
  if (Date.now() - lastSent < COOL_DOWN_MS) return OK();

  const { error } = u.email_confirmed_at
    ? await supabase.auth.resetPasswordForEmail(email, { redirectTo: ACCEPT_INVITE_URL })
    : await supabase.auth.admin.inviteUserByEmail(email, { redirectTo: ACCEPT_INVITE_URL });
  if (error) console.error("[request-invite]", u.email_confirmed_at ? "reset" : "invite", error.message);
  return OK();
}
