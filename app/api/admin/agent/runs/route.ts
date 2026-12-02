import { NextRequest, NextResponse, after } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { AGENT_MODELS } from "@/lib/agent/models";
import { TASK_INFO, TaskType } from "@/lib/agent/task-info";
import { agentConfigured, startAgentTask } from "@/lib/agent/run";
import { loadRunViews } from "@/lib/agent/runs-view";

// The work runs after the response (see after()); its one Claude call stops itself at 55 seconds
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;
/**
 * GET /api/admin/agent/runs
 * Admin only. INTERNAL. The latest runs, a scoreboard per job type and model,
 * and whether the agent is set up.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");

  const supabase = createAdminSupabaseClient();
  const { data: all } = await supabase.from("agent_runs").select("task_type, model, status, verdict, cost_usd, duration_ms").limit(5000);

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

  return NextResponse.json({
    configured: agentConfigured(),
    runs: await loadRunViews({ limit: 60 }),
    scoreboard: [...board.values()],
  });
}

/**
 * POST /api/admin/agent/runs
 * Admin only. Body: { by, client_id, task_type, model }. Starts one job and returns it at once;
 * the agent works in the background and the job page shows it finishing.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (typeof input.client_id !== "string" || !UUID_RE.test(input.client_id)) return NextResponse.json({ error: "Choose a client" }, { status: 400 });
  if (!(input.task_type in TASK_INFO)) return NextResponse.json({ error: "Unknown job" }, { status: 400 });
  if (!(input.model in AGENT_MODELS)) return NextResponse.json({ error: "Unknown model" }, { status: 400 });

  const result = await startAgentTask(input.client_id, input.task_type as TaskType, input.model, input.by);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  after(result.work);
  return NextResponse.json({ run: result.run });
}
