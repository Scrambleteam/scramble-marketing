import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { auditStartUrl, runSiteAudit } from "@/lib/site-audit/run";

// A crawl of up to 150 pages stops itself at 45 seconds; this leaves room to save the results
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * GET /api/admin/clients/[id]/audit
 * Admin only. The latest audits for this client (newest first, with findings
 * on the latest), and the address an audit would start from.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  const [{ data: audits }, { data: client }] = await Promise.all([
    supabase
      .from("site_audits")
      .select("id, start_url, status, started_at, finished_at, pages_crawled, truncated, summary, findings, error, run_by")
      .eq("scramble_user_id", id)
      .order("started_at", { ascending: false })
      .limit(8),
    supabase.from("scramble_users").select("website_domain, site_url").eq("id", id).single(),
  ]);

  const list = (audits ?? []).map((a, i) => (i === 0 ? a : { ...a, findings: [] }));
  return NextResponse.json({ audits: list, defaultUrl: client ? auditStartUrl(client) : null });
}

/**
 * POST /api/admin/clients/[id]/audit
 * Admin only. Body: { by, url? }. Crawls the client's website (or the address
 * given), saves the audit and posts the findings to the inbox. Read-only: it
 * never changes anything on the site.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  const url = typeof input.url === "string" && input.url.trim() ? input.url.trim().slice(0, 300) : undefined;

  const result = await runSiteAudit(id, input.by, url);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
