import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { refreshReportNumbers } from "@/lib/reports/monthly";
import { cleanContent, cleanSocial, monthPeriods, ReportData } from "@/lib/reports/types";

// "refresh" re-reads Search Console and GA4
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;
const COLUMNS = "id, month, status, data, content, facts, model, cost_usd, generated_at, generated_by, updated_at, updated_by, published_at, published_by";

/**
 * GET /api/admin/clients/[id]/reports/[reportId]
 * Admin only. One report in full, including the internal facts it was drafted from.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id, reportId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(reportId)) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const supabase = createAdminSupabaseClient();
  const [{ data: report }, { data: client }] = await Promise.all([
    supabase.from("monthly_reports").select(COLUMNS).eq("id", reportId).eq("scramble_user_id", id).maybeSingle(),
    supabase.from("scramble_users").select("company_name").eq("id", id).maybeSingle(),
  ]);
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  return NextResponse.json({ report, companyName: (client?.company_name ?? "").trim() });
}

/**
 * PATCH /api/admin/clients/[id]/reports/[reportId]
 * Admin only. Body is one of:
 *   { by, content }               save edits (a published report stays published)
 *   { by, social }                save the social numbers typed in by the team
 *   { by, action: "refresh" }     re-read the numbers and charts, keeping the words
 *   { by, action: "publish" }     the client can now see it
 *   { by, action: "unpublish" }   hide it from the client again
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; reportId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id, reportId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(reportId)) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });

  const now = new Date().toISOString();
  let patch: Record<string, unknown>;
  if (input.action === "refresh") {
    const result = await refreshReportNumbers(id, reportId);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, report: { data: result.data } });
  }
  if (input.action === "publish") {
    const { data: current } = await createAdminSupabaseClient().from("monthly_reports").select("content").eq("id", reportId).eq("scramble_user_id", id).maybeSingle();
    const ok = cleanContent(current?.content);
    if ("error" in ok) return NextResponse.json({ error: ok.error }, { status: 400 });
    patch = { status: "published", published_by: input.by, published_at: now };
  } else if (input.action === "unpublish") {
    patch = { status: "draft", published_by: null, published_at: null };
  } else if (input.social !== undefined) {
    const social = cleanSocial(input.social);
    if ("error" in social) return NextResponse.json({ error: social.error }, { status: 400 });
    const supabase = createAdminSupabaseClient();
    const { data: current } = await supabase.from("monthly_reports").select("month, data").eq("id", reportId).eq("scramble_user_id", id).maybeSingle();
    if (!current) return NextResponse.json({ error: "Report not found" }, { status: 404 });
    // Last month's numbers, and the history for the growth chart, come from earlier reports
    const lastMonth = monthPeriods(current.month).previous.start.slice(0, 7);
    const { data: earlier } = await supabase
      .from("monthly_reports")
      .select("month, data")
      .eq("scramble_user_id", id)
      .lt("month", current.month)
      .order("month", { ascending: true })
      .limit(24);
    for (const s of social) {
      const rows = (earlier ?? [])
        .map((r) => ({ month: r.month as string, stat: ((r.data as ReportData | null)?.social ?? []).find((x) => x.platform === s.platform) }))
        .filter((r) => r.stat);
      const p = rows.find((r) => r.month === lastMonth)?.stat;
      s.previousFollowers = s.startedThisMonth ? 0 : p?.followers ?? null;
      s.previousViews = s.startedThisMonth ? 0 : p?.views ?? null;
      s.history = s.startedThisMonth ? [] : rows.map((r) => ({ month: r.month, followers: r.stat!.followers, views: r.stat!.views }));
    }
    patch = { data: { ...(current.data as ReportData), social }, updated_by: input.by, updated_at: now };
  } else {
    const content = cleanContent(input.content);
    if ("error" in content) return NextResponse.json({ error: content.error }, { status: 400 });
    patch = { content, updated_by: input.by, updated_at: now };
  }

  const { data, error } = await createAdminSupabaseClient()
    .from("monthly_reports")
    .update(patch)
    .eq("id", reportId)
    .eq("scramble_user_id", id)
    .select("id, status, published_at, published_by, updated_at, updated_by, data")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  return NextResponse.json({ ok: true, report: data });
}
