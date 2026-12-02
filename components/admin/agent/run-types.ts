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
  input?: { pages?: { url: string; targetKeywords?: { keyword: string; monthlySearches: number | null }[] }[] } | null;
  error: string | null;
  cost_usd: number | null;
  duration_ms: number | null;
  run_by: string | null;
  suggestion_id: string | null;
  verdict: Verdict | null;
  verdict_by: string | null;
  verdict_note: string | null;
  scramble_users: { company_name: string } | { company_name: string }[] | null;
}

export const nameOf = (r: Run) => (Array.isArray(r.scramble_users) ? r.scramble_users[0] : r.scramble_users)?.company_name || "Client";
export const fmt = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export type Tone = "action" | "wait" | "done" | "bad";

/** The five steps of a job, shown as a progress bar on the job page */
export const STEPS = ["Agent working", "Check the proposal", "Build the preview", "Look at the preview", "Live"];

/** The agent finished but proposed no changes (for example it found the audit issue isn't real) */
export const proposesNothing = (run: Run) =>
  run.status === "done" && (run.task_type === "suggestion_fix" ? (run.output?.edits ?? []).length === 0 : (run.output?.items ?? []).length === 0);

/** A run still 'running' after this long has stopped (the background work timed out) */
const STALE_MS = 4 * 60 * 1000;
export const isStale = (run: Run) => run.status === "running" && Date.now() - new Date(run.created_at).getTime() > STALE_MS;

export type Screen =
  | "working"
  | "failed"
  | "review"
  | "no_change"
  | "no_change_closed"
  | "rejected"
  | "approved_manual"
  | "prepare"
  | "building"
  | "preview"
  | "publishing"
  | "live"
  | "closed";

/**
 * Where a job is up to: the screen to show, the step on the progress bar (1 to 5),
 * a plain label for the job list, and whether it is waiting for one of us ('action').
 */
export function stageOf(run: Run, canApply: boolean): { label: string; tone: Tone; step: number; screen: Screen } {
  if (run.status === "running") {
    return isStale(run)
      ? { label: "The agent stopped", tone: "bad", step: 1, screen: "failed" }
      : { label: "Agent is working", tone: "wait", step: 1, screen: "working" };
  }
  if (run.status === "failed") return { label: "Failed", tone: "bad", step: 1, screen: "failed" };
  const pr = run.pull_request;
  if (pr) {
    const s = pr.statuses;
    if (s.verified) return { label: "Live", tone: "done", step: 5, screen: "live" };
    if (s.merged || s.not_live) return { label: "Going live", tone: "wait", step: 5, screen: "publishing" };
    if (s.closed && !s.pr_open) return { label: "Closed without publishing", tone: "done", step: 4, screen: "closed" };
    if (s.pr_open && pr.preview_ready) return { label: "Preview ready: look at it", tone: "action", step: 4, screen: "preview" };
    if (s.pr_open) return { label: "Building the preview", tone: "wait", step: 3, screen: "building" };
  }
  if (run.verdict === "rejected") return { label: "Rejected", tone: "done", step: 2, screen: "rejected" };
  if (proposesNothing(run)) {
    return run.verdict
      ? { label: "Closed: no change needed", tone: "done", step: 2, screen: "no_change_closed" }
      : { label: "Nothing to change: check why", tone: "action", step: 2, screen: "no_change" };
  }
  if (run.verdict) {
    return canApply
      ? { label: "Approved: build the preview", tone: "action", step: 3, screen: "prepare" }
      : { label: "Approved (apply by hand)", tone: "done", step: 2, screen: "approved_manual" };
  }
  return { label: "Check the proposal", tone: "action", step: 2, screen: "review" };
}
