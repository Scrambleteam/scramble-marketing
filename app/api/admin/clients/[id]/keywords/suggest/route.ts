import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { agentConfigured, MONTHLY_BUDGET_USD, spentThisMonth } from "@/lib/agent/run";
import { suggestKeywords } from "@/lib/keyword-suggest";
import { logActivity } from "@/lib/activity";

export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/clients/[id]/keywords/suggest
 * Admin only. Body: { by }. Asks Claude for searches this client's pages could
 * target. Claude is given only the site's public page text and the brief:
 * never Search Console, Analytics or Ads data. Suggestions are saved as
 * candidates for the team to approve or reject.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  if (!agentConfigured()) return NextResponse.json({ error: "The agent isn't set up yet (ANTHROPIC_API_KEY)." }, { status: 503 });
  if ((await spentThisMonth()) >= MONTHLY_BUDGET_USD) {
    return NextResponse.json({ error: `This month's agent budget ($${MONTHLY_BUDGET_USD}) has been used.` }, { status: 429 });
  }

  const supabase = createAdminSupabaseClient();
  const result = await suggestKeywords(id);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });

  const { data: existing } = await supabase.from("client_keywords").select("keyword").eq("scramble_user_id", id);
  const have = new Set((existing ?? []).map((r) => r.keyword));
  const fresh = result.suggestions.filter((s) => !have.has(s.keyword));
  if (fresh.length > 0) {
    const { error } = await supabase.from("client_keywords").insert(
      fresh.map((s) => ({ scramble_user_id: id, keyword: s.keyword, source: "suggested", status: "candidate", target_page: s.page, reason: s.reason, created_by: input.by }))
    );
    if (error) {
      console.error("[keywords suggest]", error);
      return NextResponse.json({ error: "Couldn't save the suggestions" }, { status: 500 });
    }
  }
  await logActivity(
    supabase,
    id,
    "keywords",
    fresh.length
      ? `Agent suggested ${fresh.length} new search${fresh.length === 1 ? "" : "es"} to review: ${fresh.slice(0, 5).map((f) => `"${f.keyword}"`).join(", ")}${fresh.length > 5 ? "…" : ""}`
      : "Agent looked for new searches but found none that weren't already on the list",
    input.by
  );
  return NextResponse.json({ added: fresh.length, skipped: result.suggestions.length - fresh.length });
}
