/**
 * Server-only: loads agent runs together with the changes (pull requests) prepared from them,
 * for the Agent lab list and the job page.
 */

import { createAdminSupabaseClient } from "../supabase";

const COLUMNS =
  "id, created_at, scramble_user_id, task_type, model, prompt_version, status, input, output, error, input_tokens, output_tokens, cost_usd, duration_ms, run_by, suggestion_id, verdict, verdict_by, verdict_note, scramble_users(company_name)";

type ChangeRow = {
  agent_run_id: string; pr_url: string; pr_number: number; status: string; status_detail: string | null;
  task_type: string; page_url: string; before_text: string | null; after_text: string; preview_url: string | null; preview_sha: string | null;
  published_by: string | null; published_at: string | null;
};

export async function loadRunViews(opts: { id?: string; limit?: number }) {
  const supabase = createAdminSupabaseClient();
  let q = supabase.from("agent_runs").select(COLUMNS);
  q = opts.id ? q.eq("id", opts.id) : q.order("created_at", { ascending: false }).limit(opts.limit ?? 60);
  const { data: runs } = await q;

  const ids = (runs ?? []).map((r) => r.id as string);
  let changes: ChangeRow[] = [];
  if (ids.length) {
    const { data } = await supabase
      .from("site_changes")
      .select("agent_run_id, pr_url, pr_number, status, status_detail, task_type, page_url, before_text, after_text, preview_url, preview_sha, published_by, published_at")
      .in("agent_run_id", ids)
      .order("created_at", { ascending: true });
    changes = (data ?? []) as ChangeRow[];
  }

  const byRun = new Map<string, { pr_url: string; pr_number: number; preview_url: string | null; preview_ready: boolean; status_detail: string | null; published_by: string | null; published_at: string | null; statuses: Record<string, number>; items: { kind: string; page_url: string; before: string | null; after: string; status: string }[] }>();
  for (const c of changes) {
    const e = byRun.get(c.agent_run_id) ?? { pr_url: c.pr_url, pr_number: c.pr_number, preview_url: c.preview_url, preview_ready: !!c.preview_sha, status_detail: c.status_detail, published_by: c.published_by, published_at: c.published_at, statuses: {}, items: [] };
    // Ready only when every change in the pull request has a preview built from it
    if (!c.preview_sha && c.status === "pr_open") e.preview_ready = false;
    e.statuses[c.status] = (e.statuses[c.status] ?? 0) + 1;
    e.items.push({ kind: c.task_type, page_url: c.page_url, before: c.before_text, after: c.after_text, status: c.status });
    byRun.set(c.agent_run_id, e);
  }
  return (runs ?? []).map((r) => ({ ...r, pull_request: byRun.get(r.id as string) ?? null }));
}
