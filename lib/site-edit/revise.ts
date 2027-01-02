/**
 * Server-only: acts on the team's feedback about a prepared change.
 *
 * Feedback can ask for two kinds of thing, and the builder handles both in one go:
 *  1. Different wording for the items it proposed (titles, descriptions, alt text).
 *  2. Any other change to the site the team noticed in the preview (a wrong name,
 *     a layout problem on another page). For these the agent reads the relevant
 *     file and proposes exact find-and-replace edits (see free-edit.ts).
 *
 * Everything lands as new commits on the SAME pull request, so Vercel builds a new
 * preview. The earlier preview no longer counts: publishing needs a preview of the
 * latest version, and the team approves it again.
 */

import { createAdminSupabaseClient } from "../supabase";
import { AGENT_MODELS, AgentModel, DEFAULT_MODEL, costUsd } from "../agent/models";
import { callJson } from "../agent/call";
import { SYSTEM_PROMPT, readPage } from "../agent/tasks";
import { MONTHLY_BUDGET_USD, agentConfigured, spentThisMonth } from "../agent/run";
import { GithubError, commentOnPullRequest, getFileText, listEditableFiles, parseRepo, putFile } from "../github";
import { setDescription, setTitle, updateImageAlt, pathForUrl } from "./static-html";
import { EDITABLE, applyEdits, planFeedback, proposeEdits } from "./free-edit";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

export interface ReviseResult {
  wordingChanged: number;
  wordingTotal: number;
  pageEdits: number;
  notes: { page: string; note: string }[];
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["number", "changed", "text", "note"],
        properties: { number: { type: "integer" }, changed: { type: "boolean" }, text: { type: "string" }, note: { type: "string" } },
      },
    },
  },
} as const;

const KIND: Record<string, string> = { meta_titles: "page title", meta_descriptions: "meta description", alt_text: "image alt text" };

export async function reviseChange(runId: string, by: string, feedback: string): Promise<ReviseResult | { error: string; status: number }> {
  if (!agentConfigured()) return { error: "The agent isn't set up yet (ANTHROPIC_API_KEY is missing in Vercel).", status: 503 };
  const text = feedback.trim();
  if (!text) return { error: "Write your feedback first.", status: 400 };

  const supabase = createAdminSupabaseClient();
  const { data: run } = await supabase.from("agent_runs").select("id, scramble_user_id, task_type, model, input").eq("id", runId).single();
  if (!run) return { error: "Run not found", status: 404 };
  if (await isClientPaused(run.scramble_user_id)) return { error: PAUSED_MESSAGE, status: 423 };

  const { data: allRows } = await supabase
    .from("site_changes")
    .select("id, task_type, page_url, file_path, before_text, after_text, branch, pr_number, pr_url, target_url, revision")
    .eq("agent_run_id", runId)
    .eq("status", "pr_open")
    .order("created_at", { ascending: true });
  const rows = (allRows ?? []).filter((r) => r.task_type !== "page_edit");
  if (!allRows?.length) return { error: "There's no open change to give feedback on. Press Check status.", status: 404 };

  const { data: conn } = await supabase.from("site_connections").select("github_repo, mode").eq("scramble_user_id", run.scramble_user_id).maybeSingle();
  const repo = parseRepo(conn?.github_repo);
  if (!repo || conn?.mode !== "connected") return { error: "This client's website isn't connected to GitHub.", status: 400 };

  if ((await spentThisMonth()) >= MONTHLY_BUDGET_USD) {
    return { error: `This month's agent budget ($${MONTHLY_BUDGET_USD}) has been used. Raise AGENT_MONTHLY_BUDGET_USD in Vercel to continue.`, status: 429 };
  }

  const model = (run.model in AGENT_MODELS ? run.model : DEFAULT_MODEL) as AgentModel;
  const kind = KIND[run.task_type] ?? "text";
  const client = (run.input as { client?: Record<string, string> } | null)?.client ?? {};
  const branch = allRows[0].branch;
  const prNumber = allRows[0].pr_number;
  let inputTokens = 0;
  let outputTokens = 0;
  const notes: { page: string; note: string }[] = [];

  try {
    // What does the feedback ask for?
    const siteFilePaths = await listEditableFiles(repo, branch);
    const { data: auditPages } = await supabase.from("site_audit_pages").select("url, title, audit_id, site_audits!inner(scramble_user_id, started_at)").eq("site_audits.scramble_user_id", run.scramble_user_id).order("audit_id", { ascending: false }).limit(300);
    const fileSet = new Set(siteFilePaths);
    const titles = new Map<string, string>();
    for (const p of auditPages ?? []) {
      const path = pathForUrl(p.url as string, fileSet);
      if (path && p.title && !titles.has(path)) titles.set(path, p.title as string);
    }
    const itemSummary = rows.map((r, i) => `${i + 1}. ${r.target_url ?? r.page_url}: ${r.after_text}`).join("\n");
    const planned = await planFeedback(model, text, itemSummary || "(no wording items)", siteFilePaths.map((p) => ({ path: p, title: titles.get(p) ?? null })));
    inputTokens += planned.inputTokens;
    outputTokens += planned.outputTokens;
    const plan = planned.plan;

    const files = new Map<string, { text: string; sha: string }>();
    const load = async (path: string) => {
      if (!files.has(path)) files.set(path, await getFileText(repo, path, branch));
      return files.get(path)!;
    };

    // 1. Revised wording for the items (only if the feedback is about them)
    let wordingChanged = 0;
    const wordingApplied: { id: string; text: string; revision: number }[] = [];
    if (plan.reviseItems && rows.length > 0) {
      const blocks: string[] = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const page = run.task_type === "alt_text" ? null : await readPage(r.page_url);
        blocks.push(`Item ${i + 1}: ${r.target_url ?? r.page_url}\nOriginal ${kind}: ${r.before_text ?? "(none)"}\nYour current proposal: ${r.after_text}` + (page ? `\nMain heading: ${page.h1.join(" | ") || "(none)"}\nPage text (start): ${page.text.slice(0, 700)}` : ""));
      }
      const prompt = [
        `About the client\nBusiness: ${client.businessName ?? ""}\nWebsite: ${client.website ?? ""}${client.description ? `\nWhat they do: ${client.description}` : ""}${client.serviceArea ? `\nService area: ${client.serviceArea}` : ""}`,
        `You proposed new ${kind}s for these pages. A member of the team (${by}) has reviewed them and given this feedback:\n\n"${text}"\n\nRevise your proposals to follow the feedback. Change only the items the feedback applies to, and keep the others exactly as they are (changed: false, with the same text). Keep every rule from before (honest, British English, within the length limits, no keyword stuffing). Each note says in one short sentence what you changed or why you didn't. Return one entry per item, numbered as below.`,
        blocks.join("\n\n"),
      ].join("\n\n");
      const revised = await callJson<{ items: { number: number; changed: boolean; text: string; note: string }[] }>({ source: "site_edit_revise", model, system: SYSTEM_PROMPT, prompt, schema: SCHEMA as unknown as Record<string, unknown>, maxTokens: 6000 });
      inputTokens += revised.inputTokens;
      outputTokens += revised.outputTokens;
      for (const p of revised.data.items) {
        const row = rows[p.number - 1];
        if (!row) continue;
        if (p.note) notes.push({ page: row.target_url ?? row.page_url, note: p.note });
        const next = p.text.trim();
        if (!p.changed || !next || next === row.after_text || next.length > 1000) continue;
        const file = await load(row.file_path);
        const result =
          run.task_type === "meta_titles" ? setTitle(file.text, next)
          : run.task_type === "meta_descriptions" ? setDescription(file.text, next)
          : updateImageAlt(file.text, row.page_url, row.target_url ?? "", row.after_text, next);
        if ("error" in result) {
          notes.push({ page: row.page_url, note: `Couldn't apply the revision: ${result.error}` });
          continue;
        }
        file.text = result.html;
        wordingApplied.push({ id: row.id, text: next, revision: (row.revision ?? 0) + 1 });
      }
      wordingChanged = wordingApplied.length;
    }

    // 2. Page edits (anything else the feedback asks for)
    const pageEdits: { path: string; find: string; replace: string }[] = [];
    if (plan.files.length > 0) {
      const planned = plan.files.filter((f) => EDITABLE.test(f.path));
      const texts = await Promise.all(planned.map(async (f) => ({ path: f.path, text: (await load(f.path)).text })));
      for (const f of planned) {
        const current = await load(f.path);
        const proposal = await proposeEdits(model, text, { path: f.path, text: current.text }, texts.filter((t) => t.path !== f.path), f.why);
        if ("error" in proposal) {
          notes.push({ page: f.path, note: proposal.error });
          continue;
        }
        inputTokens += proposal.inputTokens;
        outputTokens += proposal.outputTokens;
        if (proposal.cannotDo) notes.push({ page: f.path, note: `Couldn't do this: ${proposal.cannotDo}` });
        const result = applyEdits(current.text, proposal.edits);
        for (const r of result.rejected) notes.push({ page: f.path, note: `Skipped an edit: ${r.reason}` });
        for (const a of result.applied) {
          notes.push({ page: f.path, note: a.explanation });
          pageEdits.push({ path: f.path, find: a.find, replace: a.replace });
        }
        current.text = result.text;
      }
    }

    // Commit what changed, one commit per file, on the same branch
    const touched = new Set<string>();
    for (const a of wordingApplied) touched.add(rows.find((r) => r.id === a.id)!.file_path);
    for (const e of pageEdits) touched.add(e.path);
    for (const path of touched) {
      const f = files.get(path)!;
      await putFile(repo, path, f.text, `SEO: changes to ${path} after feedback from ${by}\n\nMade by the Scramble agent (run ${runId.slice(0, 8)}).`, branch, f.sha);
    }
    for (const a of wordingApplied) {
      await supabase.from("site_changes").update({ after_text: a.text, revision: a.revision, preview_sha: null, status_detail: "Revised after feedback. Waiting for a new preview" }).eq("id", a.id);
    }

    // Record the page edits as changes on this pull request, and make the earlier preview stale
    if (pageEdits.length > 0) {
      const origin = (() => {
        try {
          return new URL(rows[0]?.page_url ?? allRows[0].page_url).origin;
        } catch {
          return "";
        }
      })();
      await supabase.from("site_changes").insert(
        pageEdits.map((e) => ({
          scramble_user_id: run.scramble_user_id,
          agent_run_id: runId,
          task_type: "page_edit",
          page_url: `${origin}/${e.path.replace(/(^|\/)index\.html$/, "$1")}`,
          file_path: e.path,
          before_text: e.find.slice(0, 2000),
          after_text: e.replace,
          branch,
          pr_number: prNumber,
          pr_url: allRows[0].pr_url,
          created_by: by,
        }))
      );
    }
    if (wordingChanged + pageEdits.length > 0) {
      await supabase.from("site_changes").update({ preview_sha: null, status_detail: "Changed after feedback. Waiting for a new preview" }).eq("agent_run_id", runId).eq("pr_number", prNumber).eq("status", "pr_open");
      try {
        await commentOnPullRequest(repo, prNumber, `**Changed after feedback from ${by}:**\n\n> ${text.replace(/\n/g, "\n> ")}\n\n${notes.map((n) => `- ${n.page}: ${n.note}`).join("\n")}\n\nA new preview will be built. Look at it and approve it again in the Scramble Agent lab.`);
      } catch {
        // the comment is a courtesy
      }
    }

    await supabase.from("agent_feedback").insert({
      scramble_user_id: run.scramble_user_id,
      agent_run_id: runId,
      pr_number: prNumber,
      feedback: text.slice(0, 2000),
      given_by: by,
      changed_count: wordingChanged + pageEdits.length,
      summary: notes.map((n) => n.note).join(" | ").slice(0, 1000),
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_usd: costUsd(model, inputTokens, outputTokens),
    });
    await supabase.from("client_notes").insert({
      scramble_user_id: run.scramble_user_id,
      type: "action",
      content: `Feedback on pull request #${prNumber} from ${by}: "${text.slice(0, 200)}". Agent changed ${wordingChanged} wording item${wordingChanged === 1 ? "" : "s"} and made ${pageEdits.length} page edit${pageEdits.length === 1 ? "" : "s"}.`,
      author: by,
    });

    return { wordingChanged, wordingTotal: rows.length, pageEdits: pageEdits.length, notes };
  } catch (err) {
    console.error("[revise]", err instanceof GithubError ? err.message : err);
    return { error: err instanceof GithubError ? err.message : err instanceof Error ? err.message : "The builder couldn't do that just now.", status: 502 };
  }
}
