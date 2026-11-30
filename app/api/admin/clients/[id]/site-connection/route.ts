import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { AGENCY_GOOGLE_EMAIL } from "@/lib/admin";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { MODES, PLATFORMS } from "@/lib/site-connection";
import { auditStartUrl } from "@/lib/site-audit/run";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const COLUMNS = "platform, mode, site_url, notes, detected_platform, detected_at, updated_at, updated_by";

/** GET /api/admin/clients/[id]/site-connection: the client's website connection (or defaults). Admin only. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  const [{ data: conn }, { data: client }] = await Promise.all([
    supabase.from("site_connections").select(COLUMNS).eq("scramble_user_id", id).maybeSingle(),
    supabase.from("scramble_users").select("website_domain, site_url").eq("id", id).single(),
  ]);
  return NextResponse.json({
    connection: conn ?? { platform: "unknown", mode: "not_set_up", site_url: null, notes: null, detected_platform: null, detected_at: null, updated_at: null, updated_by: null },
    defaultUrl: client ? auditStartUrl(client) : null,
    agencyEmail: AGENCY_GOOGLE_EMAIL,
  });
}

/**
 * PUT /api/admin/clients/[id]/site-connection
 * Admin only. Body: { by, platform, mode, site_url?, notes? }. No passwords or keys are stored.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (!(input.platform in PLATFORMS)) return NextResponse.json({ error: "Unknown platform" }, { status: 400 });
  if (!(input.mode in MODES) || input.mode === "connected") return NextResponse.json({ error: "That mode isn't available yet" }, { status: 400 });
  const siteUrl = typeof input.site_url === "string" && input.site_url.trim() ? input.site_url.trim().slice(0, 300) : null;
  if (siteUrl) {
    try {
      new URL(/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`);
    } catch {
      return NextResponse.json({ error: "That website address isn't valid" }, { status: 400 });
    }
  }
  const notes = typeof input.notes === "string" && input.notes.trim() ? input.notes.trim().slice(0, 2000) : null;

  const supabase = createAdminSupabaseClient();
  const { data: before } = await supabase.from("site_connections").select("platform, mode").eq("scramble_user_id", id).maybeSingle();
  const { data, error } = await supabase
    .from("site_connections")
    .upsert(
      { scramble_user_id: id, platform: input.platform, mode: input.mode, site_url: siteUrl, notes, updated_by: input.by, updated_at: new Date().toISOString() },
      { onConflict: "scramble_user_id" }
    )
    .select(COLUMNS)
    .single();
  if (error) {
    console.error("[site connection PUT]", error);
    return NextResponse.json({ error: "Failed to save" }, { status: 500 });
  }

  if (!before || before.platform !== input.platform || before.mode !== input.mode) {
    await supabase.from("client_notes").insert({
      scramble_user_id: id,
      type: "system",
      content: `Website: ${PLATFORMS[input.platform as keyof typeof PLATFORMS]}, ${MODES[input.mode as keyof typeof MODES].label.toLowerCase()}`,
      author: input.by,
    });
  }
  return NextResponse.json({ connection: data });
}
