import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { GithubError, getBranch, getRepoInfo, githubConfigured, listHtmlFiles, parseRepo } from "@/lib/github";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/admin/clients/[id]/site-connection/github-test
 * Admin only. Read-only: checks the saved repository can be reached with the agent's token,
 * that the branch exists and is protected, and counts the site's HTML pages.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  if (!githubConfigured()) return NextResponse.json({ ok: false, message: "GITHUB_AGENT_TOKEN isn't set in Vercel yet." });

  const supabase = createAdminSupabaseClient();
  const { data: conn } = await supabase.from("site_connections").select("github_repo, github_branch").eq("scramble_user_id", id).maybeSingle();
  const repo = parseRepo(conn?.github_repo);
  if (!repo) return NextResponse.json({ ok: false, message: "Save a GitHub repository first (owner/name)." });
  const branchName = conn?.github_branch || "main";

  let ok = false;
  let message: string;
  try {
    const [info, branch, files] = await Promise.all([getRepoInfo(repo), getBranch(repo, branchName), listHtmlFiles(repo, branchName)]);
    const problems: string[] = [];
    if (!info.canPush) problems.push("the token can't write to this repository (it needs Contents and Pull requests set to Read and write)");
    if (!branch.protected) problems.push(`the ${branchName} branch isn't protected, so the token could push live changes directly. Add a branch protection rule first`);
    if (files.length === 0) problems.push("no .html pages were found, so this doesn't look like a static HTML site");
    ok = problems.length === 0;
    message = ok
      ? `Connected to ${info.fullName}: ${files.length} HTML pages found, and ${branchName} is protected, so changes can only arrive as pull requests.`
      : `Reached ${info.fullName}, but ${problems.join("; ")}.`;
  } catch (err) {
    message = err instanceof GithubError ? err.message : "Couldn't reach GitHub.";
  }

  await supabase
    .from("site_connections")
    .update({ github_status: ok ? "ok" : "failed", github_checked_at: new Date().toISOString(), github_detail: message })
    .eq("scramble_user_id", id);
  return NextResponse.json({ ok, message });
}
