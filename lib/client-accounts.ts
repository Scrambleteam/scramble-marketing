/**
 * Manage clients: pause / resume / delete and the internal admin log.
 * Server only (service-role client). INTERNAL: nothing here reaches clients.
 *
 * Pause status lives in client_accounts, not scramble_users: is_active is owned
 * by the Stripe webhook, and clients can edit their own scramble_users row.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminSupabaseClient } from "./supabase";
import { syncTaskQuietly, type SyncableTask } from "./google-calendar";

/** Stripe statuses that mean a live subscription: a client in one of these can't be deleted */
export const LIVE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due", "unpaid"];

export const PAUSED_MESSAGE = "This client is paused. Resume them on Manage clients first.";

export type ClientAction = "added" | "invited" | "paused" | "resumed" | "deleted";

/** ids of every paused client */
export async function pausedClientIds(supabase: SupabaseClient = createAdminSupabaseClient()): Promise<Set<string>> {
  const { data, error } = await supabase.from("client_accounts").select("scramble_user_id").eq("status", "paused");
  if (error) console.error("[client-accounts] paused list", error.message);
  return new Set((data ?? []).map((r) => r.scramble_user_id as string));
}

export async function isClientPaused(clientId: string, supabase: SupabaseClient = createAdminSupabaseClient()): Promise<boolean> {
  const { data } = await supabase.from("client_accounts").select("status").eq("scramble_user_id", clientId).maybeSingle();
  return data?.status === "paused";
}

/** Is this signed-in person a paused client? (matched by login id or email) */
export async function isPausedClientLogin(user: { id: string; email?: string | null }): Promise<boolean> {
  const { data, error } = await createAdminSupabaseClient()
    .from("client_accounts")
    .select("scramble_users!inner(auth_user_id, email)")
    .eq("status", "paused");
  if (error) {
    console.error("[client-accounts] paused login check", error.message);
    return false;
  }
  const email = user.email?.toLowerCase();
  return (data ?? []).some((r) => {
    const u = (Array.isArray(r.scramble_users) ? r.scramble_users[0] : r.scramble_users) as { auth_user_id: string | null; email: string } | undefined;
    return !!u && (u.auth_user_id === user.id || (!!email && u.email.toLowerCase() === email));
  });
}

export async function logClientAction(
  supabase: SupabaseClient,
  entry: { clientId: string; businessName: string; action: ClientAction; actor: string; detail?: Record<string, unknown> }
) {
  const { error } = await supabase.from("client_admin_log").insert({
    scramble_user_id: entry.clientId,
    business_name: entry.businessName,
    action: entry.action,
    actor_email: entry.actor,
    detail: entry.detail ?? null,
  });
  if (error) console.error("[client-accounts] log", entry.action, error.message);
}

/** Suspend or restore the client's portal login (same mechanism as disabling a cold caller) */
export async function setLoginBanned(supabase: SupabaseClient, authUserId: string | null, banned: boolean) {
  if (!authUserId) return { ok: true as const };
  const { error } = await supabase.auth.admin.updateUserById(authUserId, { ban_duration: banned ? "876000h" : "none" });
  if (error) {
    console.error("[client-accounts] ban", banned, error.message);
    return { ok: false as const, error: error.message };
  }
  return { ok: true as const };
}

// ─── Delete ────────────────────────────────────────────────────────────────

/** Tables removed automatically with the client record (database cascade) */
const CASCADE_TABLES: [string, string][] = [
  ["client_workspace", "Workspace (brief and strategy)"],
  ["client_notes", "Notes and activity"],
  ["client_updates", "Client updates"],
  ["monthly_reports", "Monthly reports"],
  ["client_baselines", "Baselines"],
  ["client_keywords", "Keywords"],
  ["seo_suggestions", "SEO suggestions"],
  ["site_audits", "Website audits"],
  ["site_changes", "Website changes"],
  ["site_connections", "Website connection"],
  ["campaign_changes", "Ad campaign changes"],
  ["agent_runs", "Agent runs"],
  ["agent_feedback", "Agent feedback"],
  ["client_backlinks", "Backlinks"],
  ["client_outreach", "Outreach"],
  ["client_prospects", "Backlink prospects"],
  ["client_listings", "Directory listings"],
  ["client_listing_profiles", "Listing details"],
  ["backlink_agent_runs", "Backlink research runs"],
];

export interface DeletePreview {
  client: { id: string; company_name: string; email: string; has_login: boolean; subscription_status: string | null };
  blocked: string | null;
  removes: { label: string; count: number }[];
  keeps: { label: string; count: number }[];
}

type ClientRow = {
  id: string;
  company_name: string;
  email: string;
  auth_user_id: string | null;
  subscription_status: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
};

async function loadClient(supabase: SupabaseClient, clientId: string) {
  const { data } = await supabase
    .from("scramble_users")
    .select("id, company_name, email, auth_user_id, subscription_status, stripe_customer_id, stripe_subscription_id")
    .eq("id", clientId)
    .maybeSingle();
  return data as ClientRow | null;
}

function blockedReason(c: ClientRow): string | null {
  if (LIVE_SUBSCRIPTION_STATUSES.includes(c.subscription_status ?? "")) {
    return "This client has a live Stripe subscription. Cancel it in Stripe first, then delete them here. You can pause them in the meantime.";
  }
  return null;
}

const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;

export async function deletePreview(clientId: string): Promise<DeletePreview | null> {
  const supabase = createAdminSupabaseClient();
  const c = await loadClient(supabase, clientId);
  if (!c) return null;
  const head = { count: "exact" as const, head: true };
  const byClient = (t: string) => count(supabase.from(t).select("*", head).eq("scramble_user_id", c.id));

  const [cascades, tasks, weekly, daily, meta, google, commissions, prospects, enquiries] = await Promise.all([
    Promise.all(CASCADE_TABLES.map(async ([t, label]) => ({ label, count: await byClient(t) }))),
    byClient("team_tasks"),
    count(supabase.from("weekly_reports").select("*", head).eq("client_email", c.email)),
    count(supabase.from("daily_metrics").select("*", head).eq("client_email", c.email)),
    count(supabase.from("meta_oauth_connections").select("*", head).eq("client_id", c.email)),
    count(supabase.from("google_oauth_connections").select("*", head).in("client_id", [c.email, c.id])),
    byClient("caller_commissions"),
    byClient("caller_prospects"),
    count(supabase.from("enquiries").select("*", head).ilike("email", c.email.replace(/[\\%_]/g, (ch) => `\\${ch}`))),
  ]);

  const removes = [
    { label: "Client record and settings", count: 1 },
    ...cascades,
    { label: "Team tasks (and their calendar events)", count: tasks },
    { label: "Weekly reports", count: weekly },
    { label: "Daily metrics", count: daily },
    { label: "Stored Meta connection", count: meta },
    { label: "Stored Google connection", count: google },
    { label: "Contact-form enquiries from their email", count: enquiries },
    { label: "Portal login", count: c.auth_user_id ? 1 : 0 },
  ].filter((r) => r.count > 0);

  const keeps = [
    { label: "Cold-caller commission (kept, unlinked)", count: commissions },
    { label: "Cold-call record (kept, unlinked)", count: prospects },
    { label: "Stripe customer and invoices (left in Stripe)", count: c.stripe_customer_id || c.stripe_subscription_id ? 1 : 0 },
  ].filter((r) => r.count > 0);

  return {
    client: { id: c.id, company_name: c.company_name, email: c.email, has_login: !!c.auth_user_id, subscription_status: c.subscription_status },
    blocked: blockedReason(c),
    removes,
    keeps,
  };
}

/** Business names must match ignoring case and extra spaces */
export const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Permanently delete a client and everything linked to them.
 * Refused while their Stripe subscription is live. Commission and cold-call
 * records are kept (the database unlinks them). Stripe is never touched.
 */
export async function deleteClient(clientId: string, confirmName: string, actor: string): Promise<{ ok: true; removed: Record<string, number> } | { error: string; status: number }> {
  const supabase = createAdminSupabaseClient();
  const c = await loadClient(supabase, clientId);
  if (!c) return { error: "Client not found", status: 404 };
  if (!sameName(confirmName, c.company_name)) return { error: "The business name you typed doesn't match.", status: 400 };
  const blocked = blockedReason(c);
  if (blocked) return { error: blocked, status: 409 };

  const preview = await deletePreview(c.id);
  const removed: Record<string, number> = {};

  // 1. Tasks: take their events off the Scramble calendar, then delete them
  const { data: tasks } = await supabase
    .from("team_tasks")
    .select("id, title, owner, due_date, done, source, gcal_event_id")
    .eq("scramble_user_id", c.id);
  for (const t of (tasks ?? []) as SyncableTask[]) if (t.gcal_event_id) await syncTaskQuietly(t, { deleted: true });
  const steps: [string, PromiseLike<{ error: { message: string } | null; count?: number | null }>][] = [
    ["team_tasks", supabase.from("team_tasks").delete({ count: "exact" }).eq("scramble_user_id", c.id)],
    // 2. Stored OAuth connections (audit rows cascade) and the email-linked report tables
    ["meta_oauth_connections", supabase.from("meta_oauth_connections").delete({ count: "exact" }).eq("client_id", c.email)],
    ["google_oauth_connections", supabase.from("google_oauth_connections").delete({ count: "exact" }).in("client_id", [c.email, c.id])],
    ["weekly_reports", supabase.from("weekly_reports").delete({ count: "exact" }).eq("client_email", c.email)],
    ["daily_metrics", supabase.from("daily_metrics").delete({ count: "exact" }).eq("client_email", c.email)],
    // Their own contact-form enquiries: a deletion request covers those too
    ["enquiries", supabase.from("enquiries").delete({ count: "exact" }).ilike("email", c.email.replace(/[\\%_]/g, (ch) => `\\${ch}`))],
  ];
  for (const [table, step] of steps) {
    const { error, count: n } = await step;
    if (error) {
      console.error("[client delete]", table, error.message);
      return { error: `Stopped before deleting the client: couldn't remove ${table}. Nothing else was deleted.`, status: 500 };
    }
    removed[table] = n ?? 0;
  }

  // 3. The client record: everything else cascades; commissions and cold-call records are unlinked
  const { error: delError } = await supabase.from("scramble_users").delete().eq("id", c.id);
  if (delError) {
    console.error("[client delete] scramble_users", delError.message);
    return { error: "Couldn't delete the client record. Their tasks, connections and reports were already removed.", status: 500 };
  }

  // 4. The portal login
  let loginRemoved = false;
  if (c.auth_user_id) {
    const { error } = await supabase.auth.admin.deleteUser(c.auth_user_id);
    if (error) console.error("[client delete] auth user", error.message);
    else loginRemoved = true;
  }

  await logClientAction(supabase, {
    clientId: c.id,
    businessName: c.company_name,
    action: "deleted",
    actor,
    detail: {
      removed: Object.fromEntries((preview?.removes ?? []).map((r) => [r.label, r.count])),
      kept: Object.fromEntries((preview?.keeps ?? []).map((r) => [r.label, r.count])),
      login_removed: loginRemoved,
    },
  });
  if (c.auth_user_id && !loginRemoved)
    return { error: "The client was deleted, but their portal login couldn't be removed. Remove it in Supabase → Authentication.", status: 500 };
  return { ok: true, removed };
}
