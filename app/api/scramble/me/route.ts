import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/api-auth";

/**
 * GET /api/scramble/me?email=...
 * Returns the scramble_users profile for the authenticated user.
 * Users can only fetch their own profile.
 */
export async function GET(request: NextRequest) {
  try {
    // Auth gate: user must be logged in
    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const { searchParams } = new URL(request.url);
    const email = searchParams.get("email");

    if (!email) {
      return NextResponse.json({ error: "email is required" }, { status: 400 });
    }

    // Users can only fetch their own profile
    if (email.toLowerCase() !== user.email?.toLowerCase()) {
      return NextResponse.json({ error: "Forbidden: can only access your own profile" }, { status: 403 });
    }

    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from("scramble_users")
      .select("*")
      .eq("email", email)
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }

    return NextResponse.json(data);
  } catch (err) {
    console.error("[scramble me GET]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

/**
 * PATCH /api/scramble/me
 * Updates a scramble_users profile.
 * Users can only update their own profile.
 * Body: { email, ...fieldsToUpdate }
 */
export async function PATCH(request: NextRequest) {
  try {
    // Auth gate: user must be logged in
    const user = await getAuthenticatedUser(request);
    if (!user) return unauthorizedResponse();

    const body = await request.json();
    const { email, ...updates } = body;

    if (!email) {
      return NextResponse.json({ error: "email is required" }, { status: 400 });
    }

    // Users can only update their own profile
    if (email.toLowerCase() !== user.email?.toLowerCase()) {
      return NextResponse.json({ error: "Forbidden: can only update your own profile" }, { status: 403 });
    }

    // Whitelist updatable fields
    // tier and services are billing: only Stripe (webhook) and admins set them
    const allowed: Record<string, string | boolean | null> = {};
    if ("company_name" in updates) {
      const name = String(updates.company_name ?? "").trim();
      if (!name || name.length > 200) return NextResponse.json({ error: "Company name must be 1–200 characters" }, { status: 400 });
      allowed.company_name = name;
    }
    if ("onboarding_complete" in updates) allowed.onboarding_complete = updates.onboarding_complete === true;
    // meta_connected is set by admins when they assign the client's Meta ad account
    if ("website_domain" in updates) {
      const domain = updates.website_domain == null ? null : String(updates.website_domain).trim().slice(0, 253) || null;
      allowed.website_domain = domain;
    }
    // site_url, analytics_property_id, ads_customer_id and google_connected are
    // set by admins only (/api/admin/clients/[id]). They decide which data the
    // agency Google connection reads for this client, so a client must never
    // be able to point them at someone else's property.
    allowed.updated_at = new Date().toISOString();

    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from("scramble_users")
      .update(allowed)
      .eq("email", email)
      .select()
      .single();

    if (error) {
      console.error("[scramble me PATCH]", error);
      return NextResponse.json({ error: "Couldn't save your changes" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, user: data });
  } catch (err) {
    console.error("[scramble me PATCH]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
