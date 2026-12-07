import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { buildKeywordRows, normaliseKeyword } from "@/lib/keywords";
import { logActivity } from "@/lib/activity";

// Reads Search Console and Keyword Planner, so allow a little longer than the default
export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * GET /api/admin/clients/[id]/keywords
 * Admin only. The client's searches with Search Console performance, UK search
 * volume and the team's decisions. Internal only: never shown to clients.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  try {
    return NextResponse.json(await buildKeywordRows(id));
  } catch (err) {
    console.error("[keywords GET]", err);
    return NextResponse.json({ error: "Couldn't load keywords" }, { status: 500 });
  }
}

/**
 * POST /api/admin/clients/[id]/keywords
 * Admin only. Body: { by, keyword, status: "approved" | "rejected" | "candidate" | "undecided",
 *   targetPage?, source? }. Saves the team's decision. "undecided" clears it.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  const keyword = typeof input.keyword === "string" ? normaliseKeyword(input.keyword) : "";
  if (!keyword || keyword.length > 120) return NextResponse.json({ error: "Write a search between 1 and 120 characters" }, { status: 400 });
  if (!["approved", "rejected", "candidate", "undecided"].includes(input.status)) return NextResponse.json({ error: "Unknown status" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  if (input.status === "undecided") {
    // Searches the agent or team added stay on the list; only search-console decisions are cleared outright
    const { error } = await supabase.from("client_keywords").delete().eq("scramble_user_id", id).eq("keyword", keyword).eq("source", "search_console");
    if (error) return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
    await supabase.from("client_keywords").update({ status: "candidate", decided_by: null, decided_at: null }).eq("scramble_user_id", id).eq("keyword", keyword);
    await logActivity(supabase, id, "keywords", `Cleared the decision on "${keyword}"`, input.by);
    return NextResponse.json({ ok: true });
  }

  let targetPage: string | null = null;
  if (typeof input.targetPage === "string" && input.targetPage.trim()) {
    const page: string = input.targetPage.trim().slice(0, 500);
    if (!/^(https?:\/\/|\/)/i.test(page)) return NextResponse.json({ error: "The page must be a web address or start with /" }, { status: 400 });
    targetPage = page;
  }
  const source = ["search_console", "suggested", "manual"].includes(input.source) ? input.source : "search_console";
  const decided = input.status === "approved" || input.status === "rejected";

  const { data: existing } = await supabase.from("client_keywords").select("id, source, status, target_page").eq("scramble_user_id", id).eq("keyword", keyword).maybeSingle();
  const fields = {
    status: input.status,
    ...(input.targetPage !== undefined ? { target_page: targetPage } : {}),
    decided_by: decided ? input.by : null,
    decided_at: decided ? new Date().toISOString() : null,
  };
  const { error } = existing
    ? await supabase.from("client_keywords").update(fields).eq("id", existing.id)
    : await supabase.from("client_keywords").insert({ scramble_user_id: id, keyword, source, created_by: input.by, ...fields });
  if (error) {
    console.error("[keywords POST]", error);
    return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
  }
  const said: string[] = [];
  if (!existing || existing.status !== input.status) {
    said.push(
      input.status === "approved" ? `Approved the search "${keyword}"` :
      input.status === "rejected" ? `Rejected the search "${keyword}"` :
      existing ? `Moved "${keyword}" back to candidates` : `Added the search "${keyword}" as a candidate`
    );
  }
  if (input.targetPage !== undefined && (existing?.target_page ?? null) !== targetPage) {
    said.push(targetPage ? `target page set to ${targetPage}` : "target page cleared");
  }
  if (said.length) {
    // e.g. Approved the search "van servicing", target page set to /servicing
    const line = said.join(", ");
    await logActivity(supabase, id, "keywords", said[0].startsWith("target") ? `"${keyword}": ${line}` : line, input.by);
  }
  return NextResponse.json({ ok: true });
}
