-- Backlinks worker, phase 2 without a link data tool (2026-12-03)
-- The agent researches link opportunities on the public web; the team approves or
-- rejects each one; the agent drafts a pitch for approved ones; the team edits and
-- approves the draft before anything is sent. INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

create table if not exists client_prospects (
  id uuid primary key default gen_random_uuid(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  site_url text not null,
  site_domain text not null,
  name text not null,
  kind text not null check (kind in ('local_news', 'roundup', 'association', 'supplier_partner', 'community', 'industry', 'blog', 'other')),
  reason text not null,
  angle text,
  quality text not null check (quality in ('high', 'medium', 'low')),
  -- Business contact details published on the site itself, never guessed
  contact text,
  contact_url text,
  status text not null default 'suggested' check (status in ('suggested', 'approved', 'rejected', 'drafted')),
  source text not null default 'agent' check (source in ('agent', 'manual', 'link_tool')),
  decided_by text,
  decided_at timestamp with time zone,
  reject_reason text,
  created_by text,
  created_at timestamp with time zone not null default now(),
  unique (scramble_user_id, site_domain)
);

create index if not exists idx_client_prospects_client on client_prospects(scramble_user_id, status);

-- Agent drafts live in the outreach log, and must be approved before they're sent
alter table client_outreach add column if not exists prospect_id uuid references client_prospects(id) on delete set null;
alter table client_outreach add column if not exists subject text;
alter table client_outreach add column if not exists body text;
alter table client_outreach add column if not exists approved_by text;
alter table client_outreach add column if not exists approved_at timestamp with time zone;
alter table client_outreach drop constraint if exists client_outreach_status_check;
alter table client_outreach add constraint client_outreach_status_check
  check (status in ('drafted', 'approved', 'sent', 'replied', 'won', 'declined', 'no_reply'));

-- Each research or drafting call, with its cost (counted in the monthly agent budget)
create table if not exists backlink_agent_runs (
  id uuid primary key default gen_random_uuid(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  kind text not null check (kind in ('research', 'draft')),
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  model text not null,
  searches integer not null default 0,
  result_count integer not null default 0,
  cost_usd numeric(10, 4),
  error text,
  run_by text,
  created_at timestamp with time zone not null default now(),
  finished_at timestamp with time zone
);

create index if not exists idx_backlink_agent_runs_client on backlink_agent_runs(scramble_user_id, created_at desc);
create index if not exists idx_backlink_agent_runs_created on backlink_agent_runs(created_at);

alter table client_prospects enable row level security;
alter table backlink_agent_runs enable row level security;
revoke all on table client_prospects from anon, authenticated;
revoke all on table backlink_agent_runs from anon, authenticated;
