import { NextRequest, NextResponse, after } from "next/server";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { sendSuggestionToAgent } from "@/lib/agent/suggestion";

// The work runs after the response (see after()): the agent reads a few site files and proposes edits
// in parallel, and each Claude call stops itself at 55 seconds
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/agent/from-suggestion
 * Admin only. Body: { by, suggestion_id }. Sends a worker inbox suggestion to the agent and returns the
 * new run's id at once; the agent works in the background and the job page shows it finishing.
 * The agent only proposes: nothing on any website changes.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (typeof input.suggestion_id !== "string" || !UUID_RE.test(input.suggestion_id)) return NextResponse.json({ error: "Unknown suggestion" }, { status: 400 });

  const result = await sendSuggestionToAgent(input.suggestion_id, input.by);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  after(result.work);
  return NextResponse.json({ runId: result.run.id, job: result.job });
}
