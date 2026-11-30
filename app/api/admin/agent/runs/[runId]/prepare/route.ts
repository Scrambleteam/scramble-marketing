import { NextRequest, NextResponse } from "next/server";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { prepareChanges } from "@/lib/site-edit/prepare";

// Reads a few files from GitHub and opens one pull request
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/agent/runs/[runId]/prepare
 * Admin only. Body: { by, edits?: { "<item number>": "replacement text" } }.
 * Opens a pull request with the approved result. Never publishes: the team merges it.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ runId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { runId } = await params;
  if (!UUID_RE.test(runId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  const edits: Record<string, string> = {};
  if (input.edits && typeof input.edits === "object") {
    for (const [k, v] of Object.entries(input.edits)) if (/^\d{1,3}$/.test(k) && typeof v === "string") edits[k] = v.slice(0, 1000);
  }

  const result = await prepareChanges(runId, input.by, edits);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}
