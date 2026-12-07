-- Monthly client reports (2026-12-07)
-- One report per client per calendar month. The numbers ('data') are read from
-- Search Console, GA4 and Google Ads for that month and the month before; the
-- words ('content') are drafted by the agent from those numbers and the work
-- logged that month, then edited by the team. A report is a DRAFT until a team
-- member publishes it; clients only ever see published reports, through an API
-- that returns the client-safe parts (never 'facts', which is the internal
-- material the draft was written from). Service role only.

create table if not exists monthly_reports (
  id uuid primary key default gen_random_uuid(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text not null default 'draft' check (status in ('draft', 'published')),
  -- Client-safe numbers: measures, top searches, period dates
  data jsonb not null default '{}'::jsonb,
  -- Client-facing words: summary, highlights, work completed, next steps
  content jsonb not null default '{}'::jsonb,
  -- INTERNAL: what the draft was written from (activity, site changes, pull requests)
  facts jsonb not null default '{}'::jsonb,
  model text,
  cost_usd numeric(10, 4),
  generated_by text,
  generated_at timestamp with time zone not null default now(),
  updated_by text,
  updated_at timestamp with time zone not null default now(),
  published_by text,
  published_at timestamp with time zone,
  unique (scramble_user_id, month)
);

create index if not exists idx_monthly_reports_client on monthly_reports(scramble_user_id, month desc);

alter table monthly_reports enable row level security;
revoke all on table monthly_reports from anon, authenticated;
