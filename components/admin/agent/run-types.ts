// Types and helpers shared by the Agent lab list and the job page. Client-safe (no server imports).

import type { TaskType } from "@/lib/agent/task-info";

export type Verdict = "approved" | "approved_edited" | "rejected";

export interface PullRequestView {
  pr_url: string;
  pr_number: number;
  preview_url: string | null;
  preview_ready: boolean;
  status_detail: string | null;
  published_by: string | null;
  published_at: string | null;
  statuses: Record<string, number>;
  items: { kind: string; page_url: string; before: string | null; after: string; status: string }[];
}

export interface Run {
  id: string;
  scramble_user_id: string;
  pull_request: PullRequestView | null;
  created_at: string;
  task_type: TaskType | "suggestion_fix";
  model: string;
  status: "running" | "done" | "failed";
  output: {
    items?: Record<string, string>[];
    edits?: { path: string; find: string; replace: string; explanation: string }[];
    skipped?: { path: string; reason: string }[];
    instruction?: string;
  } | null;
  error: string | null;
  cost_usd: number | null;
  duration_ms: number | null;
  verdict: Verdict | null;
  verdict_note: string | null;
  scramble_users: { company_name: string } | { company_name: string }[] | null;
}

export const nameOf = (r: Run) => (Array.isArray(r.scramble_users) ? r.scramble_users[0] : r.scramble_users)?.company_name || "Client";
export const fmt = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export type Tone = "action" | "wait" | "done" | "bad";

/** Where a job is up to, in plain words. 'action' means it is waiting for one of us. */
export function stageOf(run: Run, canApply: boolean): { label: string; tone: Tone; step: number } {
  if (run.status === "running") return { label: "Agent is working", tone: "wait", step: 0 };
  if (run.status === "failed") return { label: "Failed", tone: "bad", step: 0 };
  const pr = run.pull_request;
  if (pr) {
    const s = pr.statuses;
    if (s.verified) return { label: "Live", tone: "done", step: 6 };
    if (s.merged || s.not_live) return { label: "Published, checking it's live", tone: "wait", step: 6 };
    if (s.closed && !s.pr_open) return { label: "Closed without publishing", tone: "done", step: 6 };
    if (s.pr_open && pr.preview_ready) return { label: "Preview ready: needs your approval", tone: "action", step: 5 };
    if (s.pr_open) return { label: "Preview is being built", tone: "wait", step: 4 };
  }
  if (run.verdict === "rejected") return { label: "Rejected", tone: "done", step: 2 };
  if (run.verdict) return canApply ? { label: "Approved: ready to prepare", tone: "action", step: 3 } : { label: "Approved (apply by hand)", tone: "done", step: 3 };
  return { label: "Needs your review", tone: "action", step: 2 };
}

export const STEPS = ["Agent's proposal", "Your review", "Prepare", "Preview", "Approve and publish", "Live"];
