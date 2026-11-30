/**
 * Server-only: turns an APPROVED agent result into a pull request on the
 * client's repository. It makes exact text edits to the site's HTML (the agent
 * supplies the wording, this code does the editing), commits them to a new
 * branch, and opens a pull request. It never touches main: the team merges the
 * pull request, and that merge is the final approval.
 */

import { createAdminSupabaseClient } from "../supabase";
import { Repo, createBranch, createPullRequest, getBranch, getFileText, listHtmlFiles, parseRepo, putFile, GithubError } from "../github";
import { pathForUrl, setDescription, setImageAlt, setTitle } from "./static-html";
import { applyEdits } from "./free-edit";

interface Item {
  index: number;
  pageUrl: string;
  imageUrl?: string;
  text: string;
  label: string;
}

export interface PrepareResult {
  prUrl: string;
  prNumber: number;
  applied: number;
  skipped: { target: string; reason: string }[];
}

const TASK_TITLE: Record<string, string> = {
  meta_titles: "update page titles",
  meta_descriptions: "update meta descriptions",
  alt_text: "add image alt text",
};

export async function prepareChanges(runId: string, by: string, edits: Record<string, string> = {}): Promise<PrepareResult | { error: string; status: number }> {
  const supabase = createAdminSupabaseClient();
  const { data: run } = await supabase
    .from("agent_runs")
    .select("id, scramble_user_id, task_type, status, verdict, output, input")
    .eq("id", runId)
    .single();
  if (!run) return { error: "Run not found", status: 404 };
  if (run.status !== "done") return { error: "That run didn't finish, so there's nothing to apply.", status: 400 };
  if (run.verdict !== "approved" && run.verdict !== "approved_edited") return { error: "Approve the result first (as it is, or good after edits).", status: 400 };

  const { data: conn } = await supabase
    .from("site_connections")
    .select("mode, github_repo, github_branch, github_status")
    .eq("scramble_user_id", run.scramble_user_id)
    .maybeSingle();
  const repo = parseRepo(conn?.github_repo);
  if (!conn || conn.mode !== "connected" || !repo || conn.github_status !== "ok") {
    return { error: "This client's website isn't connected to GitHub yet (Connections tab → Website).", status: 400 };
  }

  const { data: existing } = await supabase
    .from("site_changes")
    .select("pr_url, pr_number")
    .eq("agent_run_id", runId)
    .in("status", ["pr_open", "merged", "verified", "not_live"])
    .limit(1);
  if (existing?.length) return { error: `A pull request already exists for this run: ${existing[0].pr_url}`, status: 409 };

  if (run.task_type === "suggestion_fix") return prepareSuggestionFix(run, by, repo, conn.github_branch || "main");

  // Work out what to change
  const output = (run.output ?? {}) as { items?: Record<string, string>[] };
  const input = (run.input ?? {}) as { images?: { pageUrl: string; imageUrl: string }[] };
  const items: Item[] = [];
  (output.items ?? []).forEach((it, index) => {
    const override = edits[String(index)]?.trim();
    if (run.task_type === "meta_titles") items.push({ index, pageUrl: it.url, text: override || it.proposed_title, label: it.url });
    else if (run.task_type === "meta_descriptions") items.push({ index, pageUrl: it.url, text: override || it.proposed_description, label: it.url });
    else if (run.task_type === "alt_text") {
      const page = input.images?.find((i) => i.imageUrl === it.image_url)?.pageUrl;
      if (page) items.push({ index, pageUrl: page, imageUrl: it.image_url, text: override || it.proposed_alt, label: it.image_url });
    }
  });
  if (items.length === 0) return { error: "There's nothing to apply in this result.", status: 400 };

  // The same file can be reached at several addresses (/, /index.html, with or without www). Prefer the plain, www address.
  const preference = (u: string) => {
    try {
      const x = new URL(u);
      return (x.pathname.endsWith("index.html") ? 2 : 0) + (x.hostname.startsWith("www.") ? 0 : 1);
    } catch {
      return 9;
    }
  };
  items.sort((a, b) => preference(a.pageUrl) - preference(b.pageUrl) || a.index - b.index);

  try {
    const branch = conn.github_branch || "main";
    const [files, base] = await Promise.all([listHtmlFiles(repo, branch), getBranch(repo, branch)]);
    const fileSet = new Set(files);

    const texts = new Map<string, { text: string; sha: string }>();
    const applied: { item: Item; path: string; before: string | null }[] = [];
    const skipped: { target: string; reason: string }[] = [];

    for (const item of items) {
      if (!item.text || item.text.length > 1000) {
        skipped.push({ target: item.label, reason: "No usable text" });
        continue;
      }
      const path = pathForUrl(item.pageUrl, fileSet);
      if (!path) {
        skipped.push({ target: item.label, reason: "Couldn't find this page's file in the repository" });
        continue;
      }
      if (run.task_type !== "alt_text" && applied.some((a) => a.path === path)) {
        skipped.push({ target: item.label, reason: "Same page as another item (this file already has a change)" });
        continue;
      }
      if (!texts.has(path)) texts.set(path, await getFileText(repo, path, branch));
      const file = texts.get(path)!;
      const result =
        run.task_type === "meta_titles" ? setTitle(file.text, item.text)
        : run.task_type === "meta_descriptions" ? setDescription(file.text, item.text)
        : setImageAlt(file.text, item.pageUrl, item.imageUrl as string, item.text);
      if ("error" in result) {
        skipped.push({ target: item.label, reason: result.error });
        continue;
      }
      file.text = result.html;
      applied.push({ item, path, before: result.before });
    }
    if (applied.length === 0) return { error: `Nothing could be applied. ${skipped.map((s) => `${s.target}: ${s.reason}`).join("; ")}`, status: 422 };

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const branchName = `scramble-agent/${run.task_type.replace(/_/g, "-")}-${stamp}-${runId.slice(0, 6)}`;
    await createBranch(repo, branchName, base.sha);

    const changedPaths = [...new Set(applied.map((a) => a.path))];
    for (const path of changedPaths) {
      const file = texts.get(path)!;
      await putFile(repo, path, file.text, `SEO: ${TASK_TITLE[run.task_type] ?? "update"} on ${path}\n\nProposed by the Scramble agent (run ${runId.slice(0, 8)}), approved by ${by}.`, branchName, file.sha);
    }

    const rows = applied.map((a) => `| \`${a.path}\` | ${a.before ? a.before.replace(/\|/g, "\\|").slice(0, 160) : "_(none)_"} | ${a.item.text.replace(/\|/g, "\\|")} |`);
    const body = [
      `Proposed by the Scramble agent and approved by **${by}** in the Agent lab.`,
      "",
      "| File | Before | After |",
      "| --- | --- | --- |",
      ...rows,
      ...(skipped.length ? ["", "**Not changed:**", ...skipped.map((s) => `- ${s.target}: ${s.reason}`)] : []),
      "",
      "Review the Vercel preview below. You can approve and publish it from the Scramble Agent lab, or merge it here. **Merging publishes the change.** Closing it discards it.",
    ].join("\n");
    const pr = await createPullRequest(repo, { title: `SEO: ${TASK_TITLE[run.task_type] ?? "update"} (Scramble agent)`, head: branchName, base: branch, body });

    await supabase.from("site_changes").insert(
      applied.map((a) => ({
        scramble_user_id: run.scramble_user_id,
        agent_run_id: runId,
        task_type: run.task_type,
        page_url: a.item.pageUrl,
        file_path: a.path,
        before_text: a.before,
        after_text: a.item.text,
        target_url: a.item.imageUrl ?? null,
        branch: branchName,
        pr_number: pr.number,
        pr_url: pr.url,
        created_by: by,
      }))
    );
    await supabase.from("client_notes").insert({
      scramble_user_id: run.scramble_user_id,
      type: "action",
      content: `Agent prepared ${applied.length} change${applied.length === 1 ? "" : "s"} (${TASK_TITLE[run.task_type]}) as a pull request: ${pr.url}`,
      author: by,
    });
    return { prUrl: pr.url, prNumber: pr.number, applied: applied.length, skipped };
  } catch (err) {
    console.error("[prepare changes]", err instanceof GithubError ? err.message : err);
    return { error: err instanceof GithubError ? err.message : "Couldn't open the pull request.", status: 502 };
  }
}

async function prepareSuggestionFix(
  run: { id: string; scramble_user_id: string; output: unknown; input: unknown },
  by: string,
  repo: Repo,
  branch: string
): Promise<PrepareResult | { error: string; status: number }> {
  const supabase = createAdminSupabaseClient();
  const out = (run.output ?? {}) as { edits?: { path: string; find: string; replace: string; explanation: string }[]; instruction?: string };
  const proposed = out.edits ?? [];
  if (proposed.length === 0) return { error: "The agent proposed no edits, so there's nothing to apply.", status: 400 };
  const finding = ((run.input ?? {}) as { suggestion?: { finding?: string; summary?: string } }).suggestion;

  try {
    const base = await getBranch(repo, branch);
    const byPath = new Map<string, typeof proposed>();
    for (const e of proposed) byPath.set(e.path, [...(byPath.get(e.path) ?? []), e]);

    const files = new Map<string, { text: string; sha: string }>();
    const applied: { path: string; find: string; replace: string; explanation: string }[] = [];
    const skipped: { target: string; reason: string }[] = [];
    for (const [path, edits] of byPath) {
      const file = await getFileText(repo, path, branch);
      const result = applyEdits(file.text, edits);
      for (const r of result.rejected) skipped.push({ target: path, reason: r.reason });
      if (result.applied.length === 0) continue;
      files.set(path, { text: result.text, sha: file.sha });
      for (const a of result.applied) applied.push({ path, find: a.find, replace: a.replace, explanation: a.explanation });
    }
    if (applied.length === 0) return { error: `Nothing could be applied. ${skipped.map((s) => `${s.target}: ${s.reason}`).join("; ")}`, status: 422 };

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const branchName = `scramble-agent/fix-${(finding?.finding ?? "issue").replace(/_/g, "-")}-${stamp}-${run.id.slice(0, 6)}`;
    await createBranch(repo, branchName, base.sha);
    for (const [path, f] of files) {
      await putFile(repo, path, f.text, `SEO fix: ${finding?.summary ?? "audit issue"} (${path})\n\nProposed by the Scramble agent (run ${run.id.slice(0, 8)}), approved by ${by}.`, branchName, f.sha);
    }

    const rows = applied.map((a) => `| \`${a.path}\` | ${a.explanation.replace(/\|/g, "\\|")} |`);
    const body = [
      `Proposed by the Scramble agent from an audit finding, and approved by **${by}** in the Agent lab.`,
      "",
      `**Issue:** ${finding?.summary ?? ""}`,
      "",
      "| File | Change |",
      "| --- | --- |",
      ...rows,
      ...(skipped.length ? ["", "**Not changed:**", ...skipped.map((s) => `- ${s.target}: ${s.reason}`)] : []),
      "",
      "Review the Vercel preview below. You can approve and publish it from the Scramble Agent lab, or merge it here. **Merging publishes the change.** Closing it discards it.",
    ].join("\n");
    const pr = await createPullRequest(repo, { title: `SEO fix: ${finding?.summary ?? "audit issue"} (Scramble agent)`, head: branchName, base: branch, body });

    const { data: audit } = await supabase.from("site_audits").select("start_url").eq("scramble_user_id", run.scramble_user_id).eq("status", "done").order("started_at", { ascending: false }).limit(1).maybeSingle();
    const origin = (() => {
      try {
        return new URL(audit?.start_url ?? "").origin;
      } catch {
        return "";
      }
    })();
    await supabase.from("site_changes").insert(
      applied.map((a) => ({
        scramble_user_id: run.scramble_user_id,
        agent_run_id: run.id,
        task_type: "page_edit",
        page_url: `${origin}/${a.path.replace(/(^|\/)index\.html$/, "$1")}`,
        file_path: a.path,
        before_text: a.find.slice(0, 2000),
        after_text: a.replace,
        branch: branchName,
        pr_number: pr.number,
        pr_url: pr.url,
        created_by: by,
      }))
    );
    await supabase.from("client_notes").insert({
      scramble_user_id: run.scramble_user_id,
      type: "action",
      content: `Agent prepared a fix for "${finding?.summary ?? "an audit issue"}" (${applied.length} edit${applied.length === 1 ? "" : "s"}) as a pull request: ${pr.url}`,
      author: by,
    });
    return { prUrl: pr.url, prNumber: pr.number, applied: applied.length, skipped };
  } catch (err) {
    console.error("[prepare suggestion fix]", err instanceof GithubError ? err.message : err);
    return { error: err instanceof GithubError ? err.message : "Couldn't open the pull request.", status: 502 };
  }
}

export type { Repo };
