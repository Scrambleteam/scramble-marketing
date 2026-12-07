import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/api-auth";
import type { ReportData } from "@/lib/reports/types";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * GET /api/dashboard/reports/[reportId]
 *
 * One PUBLISHED monthly report belonging to the signed-in client: the numbers and
 * the words only. Never the internal facts it was drafted from, or who wrote it.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ reportId: string }> }) {
  const user = await getAuthenticatedUser(request);
  if (!user?.email) return unauthorizedResponse();
  const { reportId } = await params;
  if (!UUID_RE.test(reportId)) return NextResponse.json({ error: "Report not found" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  const { data: profile } = await supabase.from("scramble_users").select("id, company_name").eq("email", user.email).single();
  if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

  const { data: report } = await supabase
    .from("monthly_reports")
    .select("id, month, published_at, data, content")
    .eq("id", reportId)
    .eq("scramble_user_id", profile.id)
    .eq("status", "published")
    .maybeSingle();
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });

  // Which sources couldn't be read is for the team, not the client
  const { skipped: _skipped, ...data } = (report.data ?? {}) as ReportData;
  void _skipped;
  return NextResponse.json({ report: { ...report, data }, companyName: (profile.company_name ?? "").trim() });
}
