import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";

// Everything we hold about one client, for a data request (UK GDPR right of
// access / portability). Login tokens for Google and Meta are never included.
const BY_CLIENT_ID = [
  "client_accounts", "client_workspace", "client_notes", "client_updates", "client_baselines", "client_keywords",
  "client_listing_profiles", "client_listings", "client_outreach", "client_backlinks", "client_prospects",
  "campaign_changes", "seo_suggestions", "site_audits", "site_connections", "site_changes", "monthly_reports",
  "agent_runs", "agent_feedback", "backlink_agent_runs", "team_tasks", "client_admin_log",
] as const;
const BY_EMAIL: { table: string; column: string; select: string }[] = [
  { table: "enquiries", column: "email", select: "*" },
  { table: "weekly_reports", column: "client_email", select: "*" },
  { table: "daily_metrics", column: "client_email", select: "*" },
  { table: "google_oauth_connections", column: "client_id", select: "created_at, updated_at, google_account_email, granted_scopes" },
  { table: "meta_oauth_connections", column: "client_id", select: "created_at, updated_at, meta_account_name, granted_scopes, is_active, revoked_at" },
];

/**
 * GET /api/admin/client-accounts/:clientId/export
 * Admin only. Downloads one client's data as a JSON file.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ clientId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { clientId } = await params;
  const supabase = createAdminSupabaseClient();

  const { data: client, error } = await supabase.from("scramble_users").select("*").eq("id", clientId).maybeSingle();
  if (error) return NextResponse.json({ error: "Couldn't load the client" }, { status: 500 });
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const out: Record<string, unknown> = { exported_at: new Date().toISOString(), exported_by: admin.email, client };
  const failed: string[] = [];
  for (const table of BY_CLIENT_ID) {
    const { data, error: e } = await supabase.from(table).select("*").eq("scramble_user_id", clientId);
    if (e) failed.push(table);
    else out[table] = data ?? [];
  }
  for (const { table, column, select } of BY_EMAIL) {
    const { data, error: e } = await supabase.from(table).select(select).eq(column, client.email);
    if (e) failed.push(table);
    else out[table] = data ?? [];
  }
  // A partial export would look complete: refuse instead
  if (failed.length) {
    console.error("[client export] failed tables", failed);
    return NextResponse.json({ error: `Couldn't read: ${failed.join(", ")}. Nothing was downloaded.` }, { status: 500 });
  }

  const safeName = String(client.company_name || "client").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "client";
  return new NextResponse(JSON.stringify(out, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="scramble-data-${safeName}-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
