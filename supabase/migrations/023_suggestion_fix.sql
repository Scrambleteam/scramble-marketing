-- Send an inbox suggestion to the Agent lab (2026-12-01)
-- Agent runs can now come from a worker inbox suggestion, and a new job type
-- 'suggestion_fix' lets the agent propose exact page edits for an audit finding
-- (for example removing hidden keyword text). INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

alter table agent_runs drop constraint if exists agent_runs_task_type_check;
alter table agent_runs
  add constraint agent_runs_task_type_check
  check (task_type in ('meta_titles', 'meta_descriptions', 'alt_text', 'suggestion_fix'));

alter table agent_runs add column if not exists suggestion_id uuid references seo_suggestions(id) on delete set null;
create index if not exists idx_agent_runs_suggestion on agent_runs(suggestion_id);
