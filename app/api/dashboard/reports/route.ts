import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/api-auth";
import { toLatest } from "@/lib/reports/types";

/**
 * GET /api/dashboard/reports
 *
 * The signed-in client's PUBLISHED monthly reports, newest first: month, publish
 * date and headline, plus the newest report's highlights, work and next steps for
 * the Overview tab. Drafts and the internal facts behind a report are never returned.
 */
export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user?.email) return unauthorizedResponse();
  const supabase = createAdminSupabaseClient();
  const { data: profile } = await supabase.from("scramble_users").select("id").eq("email", user.email).single();
  if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

  const { data, error } = await supabase
    .from("monthly_reports")
    .select("id, month, published_at, content->>headline")
    .eq("scramble_user_id", profile.id)
    .eq("status", "published")
    .order("month", { ascending: false })
    .limit(36);
  if (error) {
    console.error("[dashboard reports]", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
  let latest = null;
  if (data?.length) {
    const { data: newest } = await supabase.from("monthly_reports").select("id, month, content").eq("id", data[0].id).eq("status", "published").maybeSingle();
    if (newest) latest = toLatest(newest);
  }
  const response = NextResponse.json({ reports: data ?? [], latest });
  response.headers.set("Cache-Control", "private, max-age=60");
  return response;
}
