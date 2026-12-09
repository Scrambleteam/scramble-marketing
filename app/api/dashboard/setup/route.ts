import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/api-auth";
import type { ClientSetupSite } from "@/lib/client-setup";

/**
 * GET /api/dashboard/setup
 *
 * What the signed-in client needs for their "Get set up" checklist: which
 * website platform we have on record and whether our login works. The team's
 * notes and anything else on the connection are never returned.
 */
export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user?.email) return unauthorizedResponse();
  const supabase = createAdminSupabaseClient();
  const { data: profile } = await supabase.from("scramble_users").select("id").eq("email", user.email).single();
  if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

  const { data: conn } = await supabase
    .from("site_connections")
    .select("platform, mode")
    .eq("scramble_user_id", profile.id)
    .maybeSingle();

  const site: ClientSetupSite = { platform: conn?.platform ?? "unknown", mode: conn?.mode ?? "not_set_up" };
  return NextResponse.json({ site });
}
