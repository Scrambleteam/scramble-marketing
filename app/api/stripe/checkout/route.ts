import { NextRequest, NextResponse } from "next/server";
import { createCheckoutSession, ACTIVE_SUBSCRIPTION_STATUSES } from "@/lib/stripe";
import { TierKey } from "@/lib/tiers";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/api-auth";
import { createAdminSupabaseClient } from "@/lib/supabase";

export const runtime = "nodejs";

const VALID_TIERS: TierKey[] = ["seo", "ads", "full"];

/**
 * POST /api/stripe/checkout   Body: { tier }
 * Signed-in clients only: starts Stripe Checkout for the signed-in user's own
 * email (any email in the body is ignored). New sign-ups get their checkout
 * link from /api/scramble/signup instead.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user?.email) return unauthorizedResponse();
    const { tier } = await request.json().catch(() => ({}));
    if (!VALID_TIERS.includes(tier)) return NextResponse.json({ error: "Please choose a plan." }, { status: 400 });

    const supabase = createAdminSupabaseClient();
    const { data: profile, error } = await supabase
      .from("scramble_users")
      .select("id, subscription_status")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!profile) return NextResponse.json({ error: "We couldn't find a client account for this login." }, { status: 404 });
    if (profile.subscription_status && ACTIVE_SUBSCRIPTION_STATUSES.includes(profile.subscription_status)) {
      return NextResponse.json({ error: "You already have an active plan. You can change it from Billing in your dashboard settings." }, { status: 409 });
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
    const url = await createCheckoutSession(user.email.toLowerCase(), tier as TierKey, appUrl);
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[stripe checkout]", err);
    return NextResponse.json({ error: "We couldn't open the payment page. Please try again." }, { status: 500 });
  }
}
