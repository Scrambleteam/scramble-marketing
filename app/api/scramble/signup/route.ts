import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { servicesForTier, type TierKey } from "@/lib/tiers";
import { getAuthenticatedUser } from "@/lib/api-auth";
import { isAdminEmail } from "@/lib/admin";
import { createCheckoutSession } from "@/lib/stripe";
import { takeLimit, visitorKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

const VALID_TIERS: TierKey[] = ["seo", "ads", "full"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// A brand-new login made on the sign-up page moments ago
const FRESH_SIGNUP_MS = 30 * 60 * 1000;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * POST /api/scramble/signup
 * Body: { authUserId, email, companyName, tier }
 *
 * Creates the client profile for a login made on the sign-up page, then
 * starts Stripe Checkout and returns its URL.
 *
 * It only ever acts for the person who owns the login:
 *   - a signed-in user (Bearer token) whose email matches, or
 *   - a login created in the last 30 minutes whose id and email both match
 *     (the sign-up page has no session yet when email confirmation is on).
 * It never overwrites an existing client. The only change allowed to an
 * existing profile is the same person retrying before they've subscribed.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const companyName = String(body.companyName ?? "").trim();
    const tier = body.tier as TierKey;
    const authUserId = typeof body.authUserId === "string" ? body.authUserId : "";

    if (!EMAIL_RE.test(email) || email.length > 320) return fail("Please enter a valid email address.", 400);
    if (!companyName || companyName.length > 200) return fail("Please enter your company name (up to 200 characters).", 400);
    if (!VALID_TIERS.includes(tier)) return fail("Please choose a plan.", 400);
    if (isAdminEmail(email)) return fail("This email can't be used for a client account.", 400);

    // Per visitor: 5 sign-up attempts an hour. Fails closed.
    const limit = await takeLimit("signup:visitor:hour", visitorKey(request), 3600, 5);
    if (limit === "unavailable") return fail("We couldn't set up your account just now. Please email partnerships@scramblemarketing.co.uk and we'll help.", 503);
    if (limit === "limited") return fail("Too many sign-up attempts. Please wait an hour, or email partnerships@scramblemarketing.co.uk.", 429);

    const supabase = createAdminSupabaseClient();

    // Who is asking? Either a signed-in user, or the login the sign-up page just made.
    let userId: string | null = null;
    const signedIn = await getAuthenticatedUser(request);
    if (signedIn) {
      if (signedIn.email?.toLowerCase() !== email) return fail("That email doesn't match the account you're signed in to.", 403);
      userId = signedIn.id;
    } else {
      if (!authUserId) return fail("Please sign in to continue.", 401);
      const { data: found } = await supabase.auth.admin.getUserById(authUserId);
      const u = found?.user;
      const createdAt = u?.created_at ? Date.parse(u.created_at) : 0;
      if (!u || u.email?.toLowerCase() !== email || Date.now() - createdAt > FRESH_SIGNUP_MS) {
        return fail("We couldn't confirm this sign-up. If you already have an account, please sign in instead.", 403);
      }
      userId = u.id;
    }
    const { data: authUser } = await supabase.auth.admin.getUserById(userId);
    if (authUser?.user?.app_metadata?.role === "caller") return fail("This email is used for a cold-caller login, so it can't also be a client account.", 409);

    // Never overwrite someone else's client record
    const exact = email.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const [{ data: byEmail, error: e1 }, { data: byLogin, error: e2 }] = await Promise.all([
      supabase.from("scramble_users").select("id, auth_user_id, stripe_subscription_id").ilike("email", exact).maybeSingle(),
      supabase.from("scramble_users").select("id, email").eq("auth_user_id", userId).maybeSingle(),
    ]);
    if (e1 || e2) throw e1 || e2;
    if (byLogin && byLogin.email?.toLowerCase() !== email) return fail("This login already belongs to another client account.", 409);

    if (byEmail) {
      const sameRetry = byEmail.auth_user_id === userId && !byEmail.stripe_subscription_id;
      if (!sameRetry) return fail("An account already exists for this email. Please sign in instead.", 409);
      // The same person coming back after leaving checkout: they may pick another plan
      const { error } = await supabase
        .from("scramble_users")
        .update({ company_name: companyName, tier, services: servicesForTier(tier), updated_at: new Date().toISOString() })
        .eq("id", byEmail.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("scramble_users").insert({
        auth_user_id: userId,
        email,
        company_name: companyName,
        tier,
        services: servicesForTier(tier),
        onboarding_complete: false,
        google_connected: false,
        is_active: true,
      });
      if (error) {
        if (error.code === "23505") return fail("An account already exists for this email. Please sign in instead.", 409);
        throw error;
      }
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
    let checkoutUrl: string;
    try {
      checkoutUrl = await createCheckoutSession(email, tier, appUrl);
    } catch (err) {
      console.error("[scramble signup] checkout", err);
      return fail("Your account is set up, but we couldn't open the payment page. Please try again, or email partnerships@scramblemarketing.co.uk.", 502);
    }
    return NextResponse.json({ ok: true, checkoutUrl });
  } catch (err) {
    console.error("[scramble signup]", err);
    return fail("Something went wrong setting up your account. Please try again.", 500);
  }
}
