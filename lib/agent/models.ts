// Models the Agent lab can use, with their published prices (USD per million tokens).
// Opus 5.5 is the default. The cheaper models are there so we can test whether a
// job still passes with them.

export const AGENT_MODELS = {
  "claude-opus-5-5": { label: "Claude Opus 5.5", inputPerM: 4, outputPerM: 20 },
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5", inputPerM: 2, outputPerM: 10 },
  "claude-haiku-5-5": { label: "Claude Haiku 5.5", inputPerM: 0.1, outputPerM: 0.5 },
} as const;

export type AgentModel = keyof typeof AGENT_MODELS;
export const DEFAULT_MODEL: AgentModel = "claude-opus-5-5";

export function costUsd(model: AgentModel, inputTokens: number, outputTokens: number): number {
  const m = AGENT_MODELS[model];
  return (inputTokens * m.inputPerM + outputTokens * m.outputPerM) / 1_000_000;
}
