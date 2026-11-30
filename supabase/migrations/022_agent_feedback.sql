-- Feedback to the agent before a change is published (2026-12-01)
-- The team can write feedback on a prepared change; the agent revises it on the
-- same pull request. agent_feedback records each round (who, what was said, cost).
-- site_changes gains the image address (for alt text edits) and a revision count.
-- INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

alter table site_changes add column if not exists target_url text;
alter table site_changes add column if not exists revision integer not null default 0;

create table if not exists agent_feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  agent_run_id uuid references agent_runs(id) on delete set null,
  pr_number integer not null,

  feedback text not null check (char_length(feedback) between 1 and 2000),
  given_by text not null,

  changed_count integer,
  summary text,
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10, 4)
);

create index if not exists idx_agent_feedback_run on agent_feedback(agent_run_id, created_at desc);

alter table agent_feedback enable row level security;
revoke all on table agent_feedback from anon, authenticated;
