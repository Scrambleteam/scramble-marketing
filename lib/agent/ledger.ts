/**
 * Server-only: the AI spend ledger (ai_usage_ledger, migration 039).
 *
 * Every billed Claude response is written here as soon as it arrives, before
 * its answer is checked, so failed parses, retries and redrafts all count.
 * The ledger has no link to clients, runs or reports, and can't be edited or
 * emptied, so deleting anything never lowers the month's total.
 */

import { createAdminSupabaseClient } from "../supabase";
import { AGENT_MODELS, AgentModel, costUsd } from "./models";

export interface UsageEntry {
  source: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  extraUsd?: number;
  ref?: string | null;
}

export async function recordUsage(entry: UsageEntry): Promise<void> {
  const model = entry.model in AGENT_MODELS ? (entry.model as AgentModel) : null;
  const tokensCost = model ? costUsd(model, entry.inputTokens, entry.outputTokens) : 0;
  const cost = tokensCost + (entry.extraUsd ?? 0);
  try {
    const { error } = await createAdminSupabaseClient().from("ai_usage_ledger").insert({
      source: entry.source,
      model: entry.model,
      input_tokens: entry.inputTokens,
      output_tokens: entry.outputTokens,
      extra_usd: entry.extraUsd ?? 0,
      cost_usd: Number(cost.toFixed(4)),
      ref: entry.ref ?? null,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    // Logged loudly: a missing row means that call isn't in the month's total
    console.error("[ai ledger] couldn't record usage", entry.source, err instanceof Error ? err.message : err);
  }
}

/**
 * This month's AI spend (UTC month). Fails closed: if the total can't be read,
 * it returns Infinity so callers refuse to start new AI work.
 */
export async function ledgerSpentThisMonth(): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  try {
    const { data, error } = await createAdminSupabaseClient()
      .from("ai_usage_ledger")
      .select("cost_usd")
      .gte("created_at", start.toISOString());
    if (error || !data) throw new Error(error?.message ?? "no data");
    return data.reduce((n, r) => n + Number(r.cost_usd ?? 0), 0);
  } catch (err) {
    console.error("[ai ledger] couldn't read this month's spend; blocking AI work", err instanceof Error ? err.message : err);
    return Number.POSITIVE_INFINITY;
  }
}
