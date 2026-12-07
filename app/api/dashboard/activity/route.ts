import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/api-auth";
import { toWorkItems } from "@/lib/client-activity";

/**
 * GET /api/dashboard/activity
 *
 * The signed-in client's "Work in progress" list: finished work from SEO,
 * Keywords, Backlinks and Audit, each as one plain sentence. The team's own
 * wording, who did it, internal steps and the team's notes are never returned.
 */
export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user?.email) return unauthorizedResponse();
  const supabase = createAdminSupabaseClient();
  const { data: profile } = await supabase.from("scramble_users").select("id").eq("email", user.email).single();
  if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

  const { data, error } = await supabase
    .from("client_notes")
    .select("id, created_at, area, content")
    .eq("scramble_user_id", profile.id)
    .in("area", ["seo", "keywords", "backlinks", "audit"])
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[dashboard activity]", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
  const response = NextResponse.json({ activity: toWorkItems(data ?? []) });
  response.headers.set("Cache-Control", "private, max-age=60");
  return response;
}
