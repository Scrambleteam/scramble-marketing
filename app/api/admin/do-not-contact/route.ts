import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { normaliseDomain, normalisePhone } from "@/lib/callers";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * GET  /api/admin/do-not-contact            → the list, newest first
 * POST /api/admin/do-not-contact  { phone?, website?, email?, businessName?, reason }
 *
 * Admin only. The do-not-contact list is kept apart from prospects, so it
 * survives a prospect being deleted or re-imported. Adding an entry marks any
 * matching cold-call prospect do-not-call at once, and blocks backlink
 * outreach to that website (database triggers, migration 039).
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { data, error } = await createAdminSupabaseClient()
    .from("do_not_contact")
    .select("id, created_at, phone_norm, domain, email, business_name, reason, added_by")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: "Couldn't load the list" }, { status: 500 });
  return NextResponse.json({ entries: data ?? [] });
}

export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  const phoneRaw = str(body.phone, 40);
  const websiteRaw = str(body.website, 300);
  const emailRaw = str(body.email, 320).toLowerCase();
  const reason = str(body.reason, 300);
  const businessName = str(body.businessName, 200) || null;

  const phone = phoneRaw ? normalisePhone(phoneRaw) : null;
  const domain = websiteRaw ? normaliseDomain(websiteRaw) : null;
  if (phoneRaw && !phone) return NextResponse.json({ error: "That phone number doesn't look like a UK number" }, { status: 400 });
  if (websiteRaw && !domain) return NextResponse.json({ error: "That website doesn't look right" }, { status: 400 });
  if (emailRaw && !EMAIL_RE.test(emailRaw)) return NextResponse.json({ error: "That email address doesn't look right" }, { status: 400 });
  if (!phone && !domain && !emailRaw) return NextResponse.json({ error: "Add a phone number, website or email" }, { status: 400 });
  if (!reason) return NextResponse.json({ error: "Say why (for example: asked by phone not to be called)" }, { status: 400 });

  const { data, error } = await createAdminSupabaseClient()
    .from("do_not_contact")
    .insert({ phone_norm: phone, domain, email: emailRaw || null, business_name: businessName, reason, added_by: admin.email ?? "admin" })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return NextResponse.json({ error: "That's already on the list" }, { status: 409 });
    console.error("[do-not-contact]", error.message);
    return NextResponse.json({ error: "Couldn't add it" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: data.id });
}
