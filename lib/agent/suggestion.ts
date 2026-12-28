/**
 * Server-only: sends an inbox suggestion to the agent.
 *
 * The suggestion becomes a run in the Agent lab. Audit findings that one of the
 * specialised jobs already handles (titles, descriptions, alt text) start that job.
 * Every other audit finding becomes a 'suggestion_fix': the agent reads the
 * affected pages' files and proposes exact find-and-replace edits. Nothing is
 * changed: the team grades the proposal, prepares a copy of the site, previews it
 * and approves it, as for every other job.
 */

import { logActivity, short } from "../activity";
import { createAdminSupabaseClient } from "../supabase";
import { AGENT_MODELS, DEFAULT_MODEL, costUsd } from "./models";
import { FINDING_TO_JOB } from "./task-info";
import { PROMPT_VERSION } from "./tasks";
import { AgentRunRow, MONTHLY_BUDGET_USD, agentConfigured, startAgentTask, spentThisMonth } from "./run";
import { GithubError, getFileText, listEditableFiles, parseRepo } from "../github";
import { pathForUrl } from "../site-edit/static-html";
import { applyEdits, proposeEdits } from "../site-edit/free-edit";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

const MAX_FILES = 8;

export interface SuggestionFixOutput {
  /** One entry per file that has proposed edits */
  edits: { path: string; find: string; replace: string; explanation: string }[];
  skipped: { path: string; reason: string }[];
  instruction: string;
}

/**
 * Creates the run at once and returns it with the work still to do (see
 * startAgentTask). The suggestion is marked as with the agent straight away.
 */
export async function sendSuggestionToAgent(
  suggestionId: string,
  by: string
): Promise<{ run: AgentRunRow; job: string; work: () => Promise<void> } | { error: string; status: number }> {
  if (!agentConfigured()) return { error: "The agent isn't set up yet (ANTHROPIC_API_KEY is missing in Vercel).", status: 503 };

  const supabase = createAdminSupabaseClient();
  const { data: s } = await supabase
    .from("seo_suggestions")
    .select("id, scramble_user_id, kind, dedupe_key, summary, recommendation, status")
    .eq("id", suggestionId)
    .single();
  if (!s) return { error: "Suggestion not found", status: 404 };
  if (await isClientPaused(s.scramble_user_id)) return { error: PAUSED_MESSAGE, status: 423 };
  if (s.kind !== "technical" || !s.dedupe_key?.startsWith("audit:")) {
    return { error: "The agent can only act on website audit findings so far. This kind of suggestion still needs you.", status: 400 };
  }
  const finding = s.dedupe_key.slice("audit:".length);

  // Mark it as being worked on, so the inbox shows it has gone to the agent
  const markStarted = async () => {
    await supabase.from("seo_suggestions").update({ status: "in_progress", status_by: "Agent lab", status_at: new Date().toISOString(), owner: by, updated_at: new Date().toISOString() }).eq("id", s.id).in("status", ["new", "accepted"]);
    await logActivity(supabase, s.scramble_user_id, "seo", `Sent "${short(s.summary)}" to the agent to fix`, by);
  };

  // 1. A specialised job already handles it
  const job = FINDING_TO_JOB[finding];
  if (job) {
    const result = await startAgentTask(s.scramble_user_id, job, DEFAULT_MODEL, by, s.id);
    if ("error" in result) return result;
    await markStarted();
    return { run: result.run, job, work: result.work };
  }

  // 2. Everything else: the agent proposes exact page edits
  const { data: conn } = await supabase.from("site_connections").select("github_repo, github_branch, mode").eq("scramble_user_id", s.scramble_user_id).maybeSingle();
  const repo = parseRepo(conn?.github_repo);
  if (!repo || conn?.mode !== "connected") {
    return { error: "To fix this the agent needs to read the site's files. Connect this client's website to GitHub first (Connections → Website).", status: 400 };
  }
  if ((await spentThisMonth()) >= MONTHLY_BUDGET_USD) {
    return { error: `This month's agent budget ($${MONTHLY_BUDGET_USD}) has been used. Raise AGENT_MONTHLY_BUDGET_USD in Vercel to continue.`, status: 429 };
  }

  // Which pages does the finding affect? Take them from the client's latest audit.
  const { data: audit } = await supabase
    .from("site_audits")
    .select("findings")
    .eq("scramble_user_id", s.scramble_user_id)
    .eq("status", "done")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const found = ((audit?.findings ?? []) as { type: string; items: { url: string; detail?: string }[] }[]).find((f) => f.type === finding);
  if (!found || found.items.length === 0) return { error: "This finding isn't in the client's latest audit. Run a new audit first.", status: 400 };

  const branch = conn?.github_branch || "main";
  const siteFiles = new Set(await listEditableFiles(repo, branch));
  const targets = new Map<string, string>();
  for (const item of found.items) {
    const path = pathForUrl(item.url, siteFiles);
    if (path && !targets.has(path)) targets.set(path, item.detail ?? "");
  }
  if (targets.size === 0) return { error: "Couldn't match the affected pages to files in the repository.", status: 400 };

  const instruction = `An audit of the website found this issue: ${s.summary}.\nHow to fix it: ${s.recommendation}\nMake the fix on this page.`;
  const model = DEFAULT_MODEL;

  const { data: row, error: createError } = await supabase
    .from("agent_runs")
    .insert({ scramble_user_id: s.scramble_user_id, task_type: "suggestion_fix", model, prompt_version: PROMPT_VERSION, input: { suggestion: { id: s.id, summary: s.summary, recommendation: s.recommendation, finding }, files: [...targets.keys()] }, run_by: by, suggestion_id: s.id })
    .select("*")
    .single();
  if (createError || !row) return { error: "Couldn't start the run", status: 500 };
  await markStarted();

  const work = async () => {
  const started = Date.now();
  try {
    const paths = [...targets.keys()].slice(0, MAX_FILES);
    const results = await Promise.all(
      paths.map(async (path) => {
        const file = await getFileText(repo, path, branch);
        const detail = targets.get(path);
        const proposal = await proposeEdits(model, instruction + (detail ? `\nWhat the audit saw on this page: ${detail}` : ""), { path, text: file.text }, [], "The audit found the issue on this page.");
        return { path, file, proposal };
      })
    );

    const out: SuggestionFixOutput = { edits: [], skipped: [], instruction };
    let inputTokens = 0;
    let outputTokens = 0;
    for (const r of results) {
      if ("error" in r.proposal) {
        out.skipped.push({ path: r.path, reason: r.proposal.error });
        continue;
      }
      inputTokens += r.proposal.inputTokens;
      outputTokens += r.proposal.outputTokens;
      if (r.proposal.cannotDo) out.skipped.push({ path: r.path, reason: r.proposal.cannotDo });
      // Check each edit against the file now, so what we store is known to apply cleanly
      const checked = applyEdits(r.file.text, r.proposal.edits);
      for (const e of checked.applied) out.edits.push({ path: r.path, find: e.find, replace: e.replace, explanation: e.explanation });
      for (const x of checked.rejected) out.skipped.push({ path: r.path, reason: x.reason });
    }
    if (targets.size > MAX_FILES) out.skipped.push({ path: `${targets.size - MAX_FILES} more pages`, reason: `Only the first ${MAX_FILES} pages are done per run. Send it again after merging.` });

    await supabase
      .from("agent_runs")
      .update({
        status: "done",
        output: out,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        cost_usd: costUsd(model, inputTokens, outputTokens),
        duration_ms: Date.now() - started,
      })
      .eq("id", row.id);
  } catch (err) {
    const message = err instanceof GithubError ? err.message : err instanceof Error ? err.message : "The run failed";
    console.error("[suggestion fix]", err);
    await supabase.from("agent_runs").update({ status: "failed", error: message, duration_ms: Date.now() - started }).eq("id", row.id);
  }
  };
  return { run: row as AgentRunRow, job: "suggestion_fix", work };
}

export { AGENT_MODELS };
