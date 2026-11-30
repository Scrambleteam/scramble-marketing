-- Agent lab (2026-11-30)
-- Every run of the Scramble agent is saved: what it was given, what it
-- produced, what it cost, and the team's verdict on the result. The verdicts
-- build a scoreboard that shows which job types the agent can do with only an
-- approval from the team. INTERNAL ONLY; service role only. Nothing here is
-- shown to clients.
-- NOT YET APPLIED: pending review.

create table if not exists agent_runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,

  task_type text not null check (task_type in ('meta_titles', 'meta_descriptions', 'alt_text')),
  model text not null,
  prompt_version text not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),

  -- What the agent was given (page facts and a brief summary) and what it produced
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  error text,

  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10, 4),
  duration_ms integer,
  run_by text,

  -- The team's verdict
  verdict text check (verdict is null or verdict in ('approved', 'approved_edited', 'rejected')),
  verdict_by text,
  verdict_note text,
  verdict_at timestamp with time zone
);

create index if not exists idx_agent_runs_client on agent_runs(scramble_user_id, created_at desc);
create index if not exists idx_agent_runs_task on agent_runs(task_type, model, created_at desc);

alter table agent_runs enable row level security;
revoke all on table agent_runs from anon, authenticated;
