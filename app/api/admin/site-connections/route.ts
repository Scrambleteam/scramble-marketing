import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";

/** GET /api/admin/site-connections: every client's website connection mode, for the hub. Admin only. */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { data, error } = await createAdminSupabaseClient().from("site_connections").select("scramble_user_id, mode, platform").limit(2000);
  if (error) return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  const byClient: Record<string, { mode: string; platform: string }> = {};
  for (const r of data ?? []) byClient[r.scramble_user_id] = { mode: r.mode, platform: r.platform };
  return NextResponse.json({ byClient });
}
