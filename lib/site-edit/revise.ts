/**
 * Server-only: revises a prepared change using the team's feedback.
 *
 * The agent re-writes only what the feedback asks for. Our code makes the edit
 * on the SAME pull request (new commits on the same branch), so Vercel builds a
 * new preview. The earlier preview no longer counts: publishing needs a preview
 * of the latest version.
 */

import Anthropic from "@anthropic-ai/sdk";
import { createAdminSupabaseClient } from "../supabase";
import { AGENT_MODELS, AgentModel, DEFAULT_MODEL, costUsd } from "../agent/models";
import { SYSTEM_PROMPT, readPage } from "../agent/tasks";
import { MONTHLY_BUDGET_USD, agentConfigured, spentThisMonth } from "../agent/run";
import { GithubError, commentOnPullRequest, getFileText, parseRepo, putFile } from "../github";
import { setDescription, setTitle, updateImageAlt } from "./static-html";

export interface ReviseResult {
  changed: number;
  total: number;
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
        properties: {
          number: { type: "integer" },
          changed: { type: "boolean" },
          text: { type: "string" },
          note: { type: "string" },
        },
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

  const { data: rows } = await supabase
    .from("site_changes")
    .select("id, page_url, file_path, before_text, after_text, branch, pr_number, target_url, revision")
    .eq("agent_run_id", runId)
    .eq("status", "pr_open")
    .order("created_at", { ascending: true });
  if (!rows?.length) return { error: "There's no open change to give feedback on. Press Check status.", status: 404 };

  const { data: conn } = await supabase.from("site_connections").select("github_repo, mode").eq("scramble_user_id", run.scramble_user_id).maybeSingle();
  const repo = parseRepo(conn?.github_repo);
  if (!repo || conn?.mode !== "connected") return { error: "This client's website isn't connected to GitHub.", status: 400 };

  if ((await spentThisMonth()) >= MONTHLY_BUDGET_USD) {
    return { error: `This month's agent budget ($${MONTHLY_BUDGET_USD}) has been used. Raise AGENT_MONTHLY_BUDGET_USD in Vercel to continue.`, status: 429 };
  }

  const model = (run.model in AGENT_MODELS ? run.model : DEFAULT_MODEL) as AgentModel;
  const kind = KIND[run.task_type] ?? "text";
  const client = (run.input as { client?: Record<string, string> } | null)?.client ?? {};

  // Give the agent the page facts (best effort) so it can follow feedback like "mention what the page is about"
  const blocks: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const page = run.task_type === "alt_text" ? null : await readPage(r.page_url);
    blocks.push(
      `Item ${i + 1}: ${r.target_url ?? r.page_url}\nOriginal ${kind}: ${r.before_text ?? "(none)"}\nYour current proposal: ${r.after_text}` +
        (page ? `\nMain heading: ${page.h1.join(" | ") || "(none)"}\nPage text (start): ${page.text.slice(0, 700)}` : "")
    );
  }
  const prompt = [
    `About the client\nBusiness: ${client.businessName ?? ""}\nWebsite: ${client.website ?? ""}${client.description ? `\nWhat they do: ${client.description}` : ""}${client.serviceArea ? `\nService area: ${client.serviceArea}` : ""}`,
    `You proposed new ${kind}s for these pages. A member of the team (${by}) has reviewed them and given this feedback:\n\n"${text}"\n\nRevise your proposals to follow the feedback. Change only the items the feedback applies to, and keep the others exactly as they are (changed: false, with the same text). Keep every rule from before (honest, British English, within the length limits, no keyword stuffing). If the feedback asks for something you can't do honestly from the facts given, leave that item unchanged and say why in its note. Each note should say in one short sentence what you changed or why you didn't. Return one entry per item, numbered as below.`,
    blocks.join("\n\n"),
  ].join("\n\n");

  let parsed: { items: { number: number; changed: boolean; text: string; note: string }[] };
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const anthropic = new Anthropic({ timeout: 55_000, maxRetries: 1 });
    const supportsFallback = model !== "claude-haiku-5-5";
    const response = await anthropic.beta.messages.create({
      model,
      max_tokens: 6000,
      system: SYSTEM_PROMPT,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: "user", content: prompt }],
      ...(supportsFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    if (response.stop_reason === "refusal") return { error: "Claude declined this request.", status: 422 };
    if (response.stop_reason === "max_tokens") return { error: "The answer was cut off. Try shorter feedback.", status: 422 };
    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") return { error: "Claude returned no answer.", status: 502 };
    parsed = JSON.parse(block.text);
    inputTokens = response.usage.input_tokens;
    outputTokens = response.usage.output_tokens;
  } catch (err) {
    console.error("[revise]", err);
    return {
      error:
        err instanceof Anthropic.AuthenticationError ? "The Anthropic key was rejected. Check ANTHROPIC_API_KEY in Vercel."
        : err instanceof Anthropic.APIError ? `Anthropic error ${err.status}: ${err.message}`
        : "The agent couldn't revise this just now. Try again.",
      status: 502,
    };
  }

  // Apply only what changed
  const todo = rows
    .map((row, i) => ({ row, item: parsed.items.find((p) => p.number === i + 1) }))
    .filter((x) => x.item && x.item.changed && x.item.text.trim() && x.item.text.trim() !== x.row.after_text && x.item.text.length <= 1000);

  const notes = parsed.items.map((p) => ({ page: rows[p.number - 1]?.target_url ?? rows[p.number - 1]?.page_url ?? `Item ${p.number}`, note: p.note })).filter((n) => n.note);
  let changed = 0;

  try {
    const files = new Map<string, { text: string; sha: string }>();
    const applied: { id: string; text: string; revision: number }[] = [];
    for (const { row, item } of todo) {
      if (!files.has(row.file_path)) files.set(row.file_path, await getFileText(repo, row.file_path, row.branch));
      const file = files.get(row.file_path)!;
      const next = (item as { text: string }).text.trim();
      const result =
        run.task_type === "meta_titles" ? setTitle(file.text, next)
        : run.task_type === "meta_descriptions" ? setDescription(file.text, next)
        : updateImageAlt(file.text, row.page_url, row.target_url ?? "", row.after_text, next);
      if ("error" in result) {
        notes.push({ page: row.page_url, note: `Couldn't apply the revision: ${result.error}` });
        continue;
      }
      file.text = result.html;
      applied.push({ id: row.id, text: next, revision: (row.revision ?? 0) + 1 });
    }

    const touched = new Set(todo.filter((t) => applied.some((a) => a.id === t.row.id)).map((t) => t.row.file_path));
    for (const path of touched) {
      const f = files.get(path)!;
      await putFile(repo, path, f.text, `SEO: revise ${kind}s on ${path} after feedback from ${by}\n\nRevised by the Scramble agent (run ${runId.slice(0, 8)}).`, rows[0].branch, f.sha);
    }
    for (const a of applied) {
      await supabase
        .from("site_changes")
        .update({ after_text: a.text, revision: a.revision, preview_sha: null, status_detail: "Revised after feedback. Waiting for a new preview" })
        .eq("id", a.id);
    }
    changed = applied.length;

    if (changed > 0) {
      try {
        await commentOnPullRequest(repo, rows[0].pr_number, `**Revised after feedback from ${by}:**\n\n> ${text.replace(/\n/g, "\n> ")}\n\n${notes.map((n) => `- ${n.page}: ${n.note}`).join("\n")}\n\nA new preview will be built. Approve it again in the Scramble Agent lab.`);
      } catch {
        // the comment is a courtesy
      }
    }
  } catch (err) {
    console.error("[revise apply]", err instanceof GithubError ? err.message : err);
    return { error: err instanceof GithubError ? err.message : "Couldn't update the pull request.", status: 502 };
  }

  await supabase.from("agent_feedback").insert({
    scramble_user_id: run.scramble_user_id,
    agent_run_id: runId,
    pr_number: rows[0].pr_number,
    feedback: text.slice(0, 2000),
    given_by: by,
    changed_count: changed,
    summary: notes.map((n) => n.note).join(" | ").slice(0, 1000),
    model,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cost_usd: costUsd(model, inputTokens, outputTokens),
  });
  await supabase.from("client_notes").insert({
    scramble_user_id: run.scramble_user_id,
    type: "action",
    content: `Feedback on pull request #${rows[0].pr_number} from ${by}: "${text.slice(0, 200)}". Agent revised ${changed} of ${rows.length}.`,
    author: by,
  });

  return { changed, total: rows.length, notes };
}
