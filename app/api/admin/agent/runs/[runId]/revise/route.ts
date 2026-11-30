import { NextRequest, NextResponse } from "next/server";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { reviseChange } from "@/lib/site-edit/revise";

// One Claude call plus a few GitHub calls
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/agent/runs/[runId]/revise
 * Admin only. Body: { by, feedback }. The agent revises the prepared change on the same pull request.
 * Nothing is published; a new preview has to be built and approved again.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ runId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { runId } = await params;
  if (!UUID_RE.test(runId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (typeof input.feedback !== "string" || !input.feedback.trim() || input.feedback.length > 2000) {
    return NextResponse.json({ error: "Write your feedback (up to 2,000 characters)" }, { status: 400 });
  }

  const result = await reviseChange(runId, input.by, input.feedback);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
