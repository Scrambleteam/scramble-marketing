import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { auditStartUrl } from "@/lib/site-audit/run";
import { detectPlatform } from "@/lib/site-audit/detect";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/clients/[id]/site-connection/detect
 * Admin only. Body: { url? }. Looks at the public website to guess what it is built on. Read-only.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  const supabase = createAdminSupabaseClient();
  const { data: client } = await supabase.from("scramble_users").select("website_domain, site_url").eq("id", id).single();
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const url = auditStartUrl(client, typeof input?.url === "string" ? input.url.trim().slice(0, 300) : undefined);
  if (!url) return NextResponse.json({ error: "Enter the website address first" }, { status: 400 });

  const result = await detectPlatform(url);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 502 });

  await supabase
    .from("site_connections")
    .upsert({ scramble_user_id: id, detected_platform: result.platform, detected_at: new Date().toISOString() }, { onConflict: "scramble_user_id" });
  return NextResponse.json(result);
}
