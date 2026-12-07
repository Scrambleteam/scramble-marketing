import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { MONTH_RE } from "@/lib/reports/types";
import { generateMonthlyReport } from "@/lib/reports/monthly";

// Reads Search Console, GA4, Google Ads and GitHub, then one Claude call
export const maxDuration = 120;

const UUID_RE = /^[0-9a-f-]{36}$/i;
const LIST_COLUMNS = "id, month, status, content->>headline, generated_at, generated_by, updated_at, updated_by, published_at, published_by";

/**
 * GET /api/admin/clients/[id]/reports
 * Admin only. The client's monthly reports, newest month first.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const { data, error } = await createAdminSupabaseClient()
    .from("monthly_reports")
    .select(LIST_COLUMNS)
    .eq("scramble_user_id", id)
    .order("month", { ascending: false })
    .limit(36);
  if (error) return NextResponse.json({ error: "Couldn't load reports" }, { status: 500 });
  return NextResponse.json({ reports: data ?? [] });
}

/**
 * POST /api/admin/clients/[id]/reports
 * Admin only. Body: { by, month: "YYYY-MM" }. Reads the month's numbers and work
 * log and has the agent draft the report. Redrafting replaces an unpublished draft.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (typeof input.month !== "string" || !MONTH_RE.test(input.month)) return NextResponse.json({ error: "Choose a month" }, { status: 400 });
  const thisMonth = new Date().toISOString().slice(0, 7);
  if (input.month > thisMonth) return NextResponse.json({ error: "That month hasn't happened yet" }, { status: 400 });

  const result = await generateMonthlyReport(id, input.month, input.by);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, id: result.id });
}
