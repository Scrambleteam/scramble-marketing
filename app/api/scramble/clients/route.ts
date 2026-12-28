import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAuthenticatedUser, unauthorizedResponse, forbiddenResponse } from "@/lib/api-auth";
import { isAdminEmail } from "@/lib/admin";
import { ADMIN_CLIENT_COLUMNS } from "@/lib/client-status";
import { OVERDUE_STATUSES, paymentMissedSince } from "@/lib/billing-overdue";

/**
 * GET /api/scramble/clients
 * Admin route — lists all onboarded Scramble clients (for Gabriel + Herbie).
 * Pulls from scramble_users, newest first.
 * Requires admin authentication.
 */
export async function GET(_request: NextRequest) {
  // Auth gate: admin only
  const user = await getAuthenticatedUser(_request);
  if (!user) return unauthorizedResponse();
  if (!isAdminEmail(user.email)) return forbiddenResponse("Admin access required");
  try {
    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from("scramble_users")
      .select(`${ADMIN_CLIENT_COLUMNS}, stripe_customer_id, client_accounts(status)`)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[scramble clients]", error);
      return NextResponse.json({ error: error.message, clients: [] }, { status: 500 });
    }

    const clients = await Promise.all(
      (data || []).map(async ({ stripe_customer_id, client_accounts, ...client }) => ({
        ...client,
        account_status: ((Array.isArray(client_accounts) ? client_accounts[0] : client_accounts) as { status?: string } | null)?.status === "paused" ? "paused" : "active",
        payment_failed_since: OVERDUE_STATUSES.includes(client.subscription_status || "")
          ? await paymentMissedSince(stripe_customer_id)
          : null,
      }))
    );
    return NextResponse.json({ clients });
  } catch (err) {
    console.error("[scramble clients]", err);
    return NextResponse.json({ error: "Internal error", clients: [] }, { status: 500 });
  }
}
