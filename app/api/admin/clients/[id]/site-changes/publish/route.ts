import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { GithubError, getPullRequest, mergePullRequest, parseRepo } from "@/lib/github";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/clients/[id]/site-changes/publish
 * Admin only. Body: { by, pr_number }. THE FINAL APPROVAL: publishes a prepared change to the live site
 * by merging its pull request. Refuses unless:
 *  - the change is still an open pull request for this client,
 *  - a preview of it was found and was built from the pull request's current commit
 *    (so what you looked at is exactly what goes live; the merge is also pinned to that commit),
 *  - a named team member is approving.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  const prNumber = Number(input.pr_number);
  if (!Number.isInteger(prNumber) || prNumber < 1) return NextResponse.json({ error: "Unknown pull request" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const [{ data: conn }, { data: rows }] = await Promise.all([
    supabase.from("site_connections").select("github_repo, mode").eq("scramble_user_id", id).maybeSingle(),
    supabase.from("site_changes").select("id, preview_sha, preview_url, task_type").eq("scramble_user_id", id).eq("pr_number", prNumber).eq("status", "pr_open"),
  ]);
  const repo = parseRepo(conn?.github_repo);
  if (!repo || conn?.mode !== "connected") return NextResponse.json({ error: "This client's website isn't connected to GitHub." }, { status: 400 });
  if (!rows?.length) return NextResponse.json({ error: "There's no open change for that pull request. Press Check status." }, { status: 404 });

  try {
    const pr = await getPullRequest(repo, prNumber);
    if (pr.merged || pr.state !== "open") return NextResponse.json({ error: "That pull request is no longer open. Press Check status." }, { status: 409 });
    if (!rows.every((r) => r.preview_url && r.preview_sha === pr.headSha)) {
      return NextResponse.json({ error: "The preview isn't ready, or is out of date. Press Check status, look at the preview, then approve." }, { status: 409 });
    }

    await mergePullRequest(repo, prNumber, pr.headSha, `SEO changes approved by ${input.by} (Scramble agent)`);
    const now = new Date().toISOString();
    await supabase.from("site_changes").update({ status: "merged", published_by: input.by, published_at: now, merged_at: now, status_detail: "Published. Waiting for the live site to update" }).eq("scramble_user_id", id).eq("pr_number", prNumber);
    await supabase.from("client_notes").insert({
      scramble_user_id: id,
      type: "action",
      content: `Published ${rows.length} agent change${rows.length === 1 ? "" : "s"} to the live site (pull request #${prNumber}), approved by ${input.by}.`,
      author: input.by,
    });
    return NextResponse.json({ ok: true, published: rows.length });
  } catch (err) {
    return NextResponse.json({ error: err instanceof GithubError ? err.message : "Couldn't publish." }, { status: 502 });
  }
}
