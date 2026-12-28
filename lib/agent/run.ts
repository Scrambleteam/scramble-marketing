/**
 * Server-only: runs one agent job for one client, saves the run, and returns it.
 * The agent only reads and writes text: it never changes a client's website,
 * accounts or anything a client can see. Results go to the Agent lab for the
 * team to grade.
 */

import Anthropic from "@anthropic-ai/sdk";
import { createAdminSupabaseClient } from "../supabase";
import { AGENT_MODELS, AgentModel, DEFAULT_MODEL, costUsd } from "./models";
import { OUTPUT_SCHEMAS, PROMPT_VERSION, SYSTEM_PROMPT, TaskType, buildInput, buildMessage } from "./tasks";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

export const MONTHLY_BUDGET_USD = Number(process.env.AGENT_MONTHLY_BUDGET_USD) || 25;

export function agentConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY?.trim();
}

export async function spentThisMonth(): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const supabase = createAdminSupabaseClient();
  const [{ data }, { data: fb }, { data: bl }, { data: mr }] = await Promise.all([
    supabase.from("agent_runs").select("cost_usd").gte("created_at", start.toISOString()),
    supabase.from("agent_feedback").select("cost_usd").gte("created_at", start.toISOString()),
    supabase.from("backlink_agent_runs").select("cost_usd").gte("created_at", start.toISOString()),
    // A redraft replaces the report's cost, so only the latest draft per report is counted here
    supabase.from("monthly_reports").select("cost_usd").gte("generated_at", start.toISOString()),
  ]);
  return [...(data ?? []), ...(fb ?? []), ...(bl ?? []), ...(mr ?? [])].reduce((n, r) => n + Number(r.cost_usd ?? 0), 0);
}

export interface AgentRunRow {
  id: string;
  created_at: string;
  scramble_user_id: string;
  task_type: TaskType | "suggestion_fix";
  model: string;
  prompt_version: string;
  status: "running" | "done" | "failed";
  input: unknown;
  output: unknown;
  error: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  duration_ms: number | null;
  run_by: string | null;
  verdict: "approved" | "approved_edited" | "rejected" | null;
  verdict_by: string | null;
  verdict_note: string | null;
  suggestion_id?: string | null;
}

/**
 * Creates the run straight away (status 'running') and returns it with the
 * work still to do. Routes hand `work` to Next's after(), so the team is taken
 * to the job page at once and watches it update. The run is marked done or
 * failed when the work finishes.
 */
export async function startAgentTask(
  clientId: string,
  task: TaskType,
  modelId: string,
  by: string,
  suggestionId?: string
): Promise<{ run: AgentRunRow; work: () => Promise<void> } | { error: string; status: number }> {
  if (!agentConfigured()) return { error: "The agent isn't set up yet (ANTHROPIC_API_KEY is missing in Vercel).", status: 503 };
  if (await isClientPaused(clientId)) return { error: PAUSED_MESSAGE, status: 423 };
  if (!(modelId in AGENT_MODELS)) return { error: "Unknown model", status: 400 };
  const model = (modelId || DEFAULT_MODEL) as AgentModel;

  const spent = await spentThisMonth();
  if (spent >= MONTHLY_BUDGET_USD) {
    return { error: `This month's agent budget ($${MONTHLY_BUDGET_USD}) has been used. Raise AGENT_MONTHLY_BUDGET_USD in Vercel to continue.`, status: 429 };
  }

  const input = await buildInput(task, clientId);
  if ("error" in input) return { error: input.error, status: 400 };

  const supabase = createAdminSupabaseClient();
  const { data: row, error: createError } = await supabase
    .from("agent_runs")
    .insert({ scramble_user_id: clientId, task_type: task, model, prompt_version: PROMPT_VERSION, input, run_by: by, ...(suggestionId ? { suggestion_id: suggestionId } : {}) })
    .select("*")
    .single();
  if (createError || !row) {
    console.error("[agent] create run", createError);
    return { error: "Couldn't start the run", status: 500 };
  }

  const work = async () => {
  const started = Date.now();
  try {
    const client = new Anthropic({ timeout: 55_000, maxRetries: 1 });
    // Server-side fallback is on for the models that support it, so a safety decline
    // doesn't lose the run (it is re-run on a fallback model inside the same call).
    const supportsFallback = model !== "claude-haiku-5-5";
    const response = await client.beta.messages.create({
      model,
      max_tokens: 8000,
      system: SYSTEM_PROMPT,
      output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMAS[task] } },
      messages: [{ role: "user", content: buildMessage(task, input) }],
      ...(supportsFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });

    if (response.stop_reason === "refusal") throw new Error("Claude declined this request.");
    if (response.stop_reason === "max_tokens") throw new Error("The answer was cut off. Try again with fewer pages.");
    const text = response.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") throw new Error("Claude returned no answer.");
    const output = JSON.parse(text.text);

    const inputTokens = response.usage.input_tokens;
    const outputTokens = response.usage.output_tokens;
    await supabase
      .from("agent_runs")
      .update({
        status: "done",
        output,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        cost_usd: costUsd(model, inputTokens, outputTokens),
        duration_ms: Date.now() - started,
      })
      .eq("id", row.id);
  } catch (err) {
    const message =
      err instanceof Anthropic.AuthenticationError ? "The Anthropic key was rejected. Check ANTHROPIC_API_KEY in Vercel."
      : err instanceof Anthropic.RateLimitError ? "Anthropic says we're going too fast. Try again in a minute."
      : err instanceof Anthropic.APIError ? `Anthropic error ${err.status}: ${err.message}`
      : err instanceof Error ? err.message
      : "The run failed";
    console.error("[agent] run", err);
    await supabase.from("agent_runs").update({ status: "failed", error: message, duration_ms: Date.now() - started }).eq("id", row.id);
  }
  };
  return { run: row as AgentRunRow, work };
}
