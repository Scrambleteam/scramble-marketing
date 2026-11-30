import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { AGENT_MODELS } from "@/lib/agent/models";
import { TASK_INFO, TaskType } from "@/lib/agent/task-info";
import { agentConfigured, runAgentTask } from "@/lib/agent/run";

// One run reads a few pages and makes one Claude call; the Claude call stops itself at 55 seconds
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;
const COLUMNS =
  "id, created_at, scramble_user_id, task_type, model, prompt_version, status, input, output, error, input_tokens, output_tokens, cost_usd, duration_ms, run_by, verdict, verdict_by, verdict_note, scramble_users(company_name)";

/**
 * GET /api/admin/agent/runs
 * Admin only. INTERNAL. The latest runs, a scoreboard per job type and model,
 * and whether the agent is set up.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");

  const supabase = createAdminSupabaseClient();
  const [{ data: runs }, { data: all }] = await Promise.all([
    supabase.from("agent_runs").select(COLUMNS).order("created_at", { ascending: false }).limit(25),
    supabase.from("agent_runs").select("task_type, model, status, verdict, cost_usd, duration_ms").limit(5000),
  ]);

  const board = new Map<string, { task_type: string; model: string; runs: number; graded: number; approved: number; edited: number; rejected: number; failed: number; cost: number; ms: number }>();
  for (const r of all ?? []) {
    const key = `${r.task_type}|${r.model}`;
    const b = board.get(key) ?? { task_type: r.task_type, model: r.model, runs: 0, graded: 0, approved: 0, edited: 0, rejected: 0, failed: 0, cost: 0, ms: 0 };
    b.runs++;
    if (r.status === "failed") b.failed++;
    b.cost += Number(r.cost_usd ?? 0);
    b.ms += r.duration_ms ?? 0;
    if (r.verdict) {
      b.graded++;
      if (r.verdict === "approved") b.approved++;
      else if (r.verdict === "approved_edited") b.edited++;
      else b.rejected++;
    }
    board.set(key, b);
  }

  // The changes (pull requests) prepared from each run, if any
  const ids = (runs ?? []).map((r) => r.id as string);
  type ChangeRow = {
    agent_run_id: string; pr_url: string; pr_number: number; status: string; status_detail: string | null;
    task_type: string; page_url: string; before_text: string | null; after_text: string; preview_url: string | null; preview_sha: string | null;
    published_by: string | null; published_at: string | null;
  };
  let changes: ChangeRow[] = [];
  if (ids.length) {
    const { data } = await supabase
      .from("site_changes")
      .select("agent_run_id, pr_url, pr_number, status, status_detail, task_type, page_url, before_text, after_text, preview_url, preview_sha, published_by, published_at")
      .in("agent_run_id", ids)
      .order("created_at", { ascending: true });
    changes = (data ?? []) as ChangeRow[];
  }
  const byRun = new Map<string, { pr_url: string; pr_number: number; preview_url: string | null; preview_ready: boolean; status_detail: string | null; published_by: string | null; published_at: string | null; statuses: Record<string, number>; items: { kind: string; page_url: string; before: string | null; after: string; status: string }[] }>();
  for (const c of changes) {
    const e = byRun.get(c.agent_run_id) ?? { pr_url: c.pr_url, pr_number: c.pr_number, preview_url: c.preview_url, preview_ready: !!c.preview_sha, status_detail: c.status_detail, published_by: c.published_by, published_at: c.published_at, statuses: {}, items: [] };
    e.statuses[c.status] = (e.statuses[c.status] ?? 0) + 1;
    e.items.push({ kind: c.task_type, page_url: c.page_url, before: c.before_text, after: c.after_text, status: c.status });
    byRun.set(c.agent_run_id, e);
  }

  return NextResponse.json({
    configured: agentConfigured(),
    runs: (runs ?? []).map((r) => ({ ...r, pull_request: byRun.get(r.id) ?? null })),
    scoreboard: [...board.values()],
  });
}

/**
 * POST /api/admin/agent/runs
 * Admin only. Body: { by, client_id, task_type, model }. Runs one job and saves it.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (typeof input.client_id !== "string" || !UUID_RE.test(input.client_id)) return NextResponse.json({ error: "Choose a client" }, { status: 400 });
  if (!(input.task_type in TASK_INFO)) return NextResponse.json({ error: "Unknown job" }, { status: 400 });
  if (!(input.model in AGENT_MODELS)) return NextResponse.json({ error: "Unknown model" }, { status: 400 });

  const result = await runAgentTask(input.client_id, input.task_type as TaskType, input.model, input.by);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ run: result.run });
}
