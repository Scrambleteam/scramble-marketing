import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { isAdminEmail } from "@/lib/admin";
import { servicesForTier, type TierKey } from "@/lib/tiers";
import { logClientAction } from "@/lib/client-accounts";

const TIERS: TierKey[] = ["seo", "ads", "full"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * GET /api/admin/client-accounts
 * Admin only. Every client with business name, contact email, status
 * (active / paused), plan, billing status and recent admin log entries.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const supabase = createAdminSupabaseClient();
  const [clients, log] = await Promise.all([
    supabase
      .from("scramble_users")
      .select("id, company_name, email, tier, website_domain, subscription_status, auth_user_id, created_at, client_accounts(status, paused_at, paused_by, added_by, invited_at)")
      .order("company_name"),
    supabase.from("client_admin_log").select("id, business_name, action, actor_email, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  if (clients.error) {
    console.error("[admin client-accounts GET]", clients.error);
    return NextResponse.json({ error: "Couldn't load clients" }, { status: 500 });
  }
  // Has each portal login been accepted yet? (decides "Send" vs "Resend invite")
  const accepted = new Map<string, boolean>();
  await Promise.all(
    (clients.data ?? [])
      .filter((c) => c.auth_user_id)
      .map(async (c) => {
        const { data } = await supabase.auth.admin.getUserById(c.auth_user_id as string);
        accepted.set(c.auth_user_id as string, !!(data?.user?.last_sign_in_at || data?.user?.email_confirmed_at));
      })
  );
  return NextResponse.json({
    clients: (clients.data ?? []).map(({ auth_user_id, client_accounts, ...c }) => {
      const a = (Array.isArray(client_accounts) ? client_accounts[0] : client_accounts) as
        | { status: string; paused_at: string | null; paused_by: string | null; added_by: string | null; invited_at: string | null }
        | null;
      return {
        ...c,
        status: a?.status === "paused" ? "paused" : "active",
        paused_at: a?.paused_at ?? null,
        paused_by: a?.paused_by ?? null,
        invited_at: a?.invited_at ?? null,
        has_login: !!auth_user_id,
        login_accepted: auth_user_id ? accepted.get(auth_user_id) ?? false : false,
      };
    }),
    log: log.data ?? [],
  });
}

/**
 * POST /api/admin/client-accounts
 * Admin only. Add a client: { companyName, email, website?, tier, serviceArea? }
 * Creates the client record, their workspace and their account status, the
 * same records a self sign-up ends up with. Never sends an invite; that's a
 * separate action. No passwords or payment details are taken.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const companyName = String(body.companyName ?? "").trim().slice(0, 120);
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
  const website = String(body.website ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .slice(0, 200);
  const serviceArea = String(body.serviceArea ?? "").trim().slice(0, 300);
  const tier = body.tier as TierKey;

  if (!companyName) return NextResponse.json({ error: "Add the business name" }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Add a valid contact email" }, { status: 400 });
  if (!TIERS.includes(tier)) return NextResponse.json({ error: "Choose a plan" }, { status: 400 });
  if (isAdminEmail(email)) return NextResponse.json({ error: "That's the Scramble admin email" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const exact = email.replace(/[\\%_]/g, (ch) => `\\${ch}`); // case-insensitive, no wildcards
  const [{ data: existing }, { data: caller }] = await Promise.all([
    supabase.from("scramble_users").select("id").ilike("email", exact).limit(1).maybeSingle(),
    supabase.from("callers").select("id").ilike("email", exact).limit(1).maybeSingle(),
  ]);
  if (existing) return NextResponse.json({ error: "A client with that email already exists" }, { status: 409 });
  if (caller) return NextResponse.json({ error: "That email belongs to a cold caller" }, { status: 409 });

  const { data: client, error } = await supabase
    .from("scramble_users")
    .insert({
      email,
      company_name: companyName,
      tier,
      services: servicesForTier(tier),
      website_domain: website || null,
      onboarding_complete: false,
      google_connected: false,
      is_active: true,
    })
    .select("id, company_name")
    .single();
  if (error || !client) {
    console.error("[admin client-accounts POST]", error);
    return NextResponse.json({ error: "Couldn't add the client" }, { status: 500 });
  }

  const [ws, acct] = await Promise.all([
    supabase.from("client_workspace").insert({ scramble_user_id: client.id, brief: serviceArea ? { serviceArea } : {} }),
    supabase.from("client_accounts").insert({ scramble_user_id: client.id, added_by: admin.email }),
  ]);
  if (ws.error || acct.error) {
    console.error("[admin client-accounts POST] setup", ws.error?.message, acct.error?.message);
    await supabase.from("scramble_users").delete().eq("id", client.id);
    return NextResponse.json({ error: "Couldn't finish setting up the client, so nothing was saved" }, { status: 500 });
  }

  await logClientAction(supabase, { clientId: client.id, businessName: client.company_name, action: "added", actor: admin.email ?? "admin", detail: { tier } });
  return NextResponse.json({ ok: true, id: client.id });
}
