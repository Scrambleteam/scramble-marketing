/**
 * Server-only: one structured Claude call that returns JSON matching a schema.
 * Used by the builder (revisions and page edits). Same safeguards as the Agent lab:
 * server-side fallback where the model supports it, and friendly errors.
 */

import Anthropic from "@anthropic-ai/sdk";
import type { AgentModel } from "./models";
import { recordUsage } from "./ledger";

export interface JsonCall {
  model: AgentModel;
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  effort?: "low" | "medium";
  maxTokens?: number;
  /** What the call is for, in the spend ledger (e.g. "report_draft") */
  source?: string;
  /** A run/report id, for reference in the ledger */
  ref?: string;
}

export async function callJson<T>(opts: JsonCall): Promise<{ data: T; inputTokens: number; outputTokens: number }> {
  try {
    const client = new Anthropic({ timeout: 55_000, maxRetries: 1 });
    const supportsFallback = opts.model !== "claude-haiku-5-5";
    const response = await client.beta.messages.create({
      model: opts.model,
      max_tokens: opts.maxTokens ?? 8000,
      system: opts.system,
      output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema: opts.schema } },
      messages: [{ role: "user", content: opts.prompt }],
      ...(supportsFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    // Counted straight away, so a failed parse or a cut-off answer still counts towards the budget
    await recordUsage({ source: opts.source ?? "agent_call", model: opts.model, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens, ref: opts.ref });
    if (response.stop_reason === "refusal") throw new Error("Claude declined this request.");
    if (response.stop_reason === "max_tokens") throw new Error("The answer was cut off. Try a smaller request.");
    const block = response.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") throw new Error("Claude returned no answer.");
    return { data: JSON.parse(block.text) as T, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
  } catch (err) {
    console.error("[agent call]", err);
    if (err instanceof Anthropic.AuthenticationError) throw new Error("The Anthropic key was rejected. Check ANTHROPIC_API_KEY in Vercel.");
    if (err instanceof Anthropic.RateLimitError) throw new Error("Anthropic says we're going too fast. Try again in a minute.");
    if (err instanceof Anthropic.APIError) throw new Error(`Anthropic error ${err.status}: ${err.message}`);
    throw err instanceof Error ? err : new Error("The agent couldn't do that just now.");
  }
}
