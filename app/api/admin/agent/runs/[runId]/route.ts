import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { loadRunViews } from "@/lib/agent/runs-view";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const VERDICTS = ["approved", "approved_edited", "rejected"];

/** GET /api/admin/agent/runs/[runId]: one job, with the change prepared from it (if any). Admin only. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ runId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { runId } = await params;
  if (!UUID_RE.test(runId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [run] = await loadRunViews({ id: runId });
  if (!run) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ run });
}

/**
 * PATCH /api/admin/agent/runs/[runId]
 * Admin only. Body: { by, verdict: "approved" | "approved_edited" | "rejected" | null, note? }
 * Records the team's verdict on a run. The scoreboard is built from these.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ runId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { runId } = await params;
  if (!UUID_RE.test(runId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (input.verdict !== null && !VERDICTS.includes(input.verdict)) return NextResponse.json({ error: "Unknown verdict" }, { status: 400 });
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 1000) : null;

  const { data, error } = await createAdminSupabaseClient()
    .from("agent_runs")
    .update({
      verdict: input.verdict,
      verdict_by: input.verdict ? input.by : null,
      verdict_note: input.verdict ? note || null : null,
      verdict_at: input.verdict ? new Date().toISOString() : null,
    })
    .eq("id", runId)
    .select("id, verdict, verdict_by, verdict_note")
    .single();
  if (error || !data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ run: data });
}
