-- GitHub connector for sites Scramble builds and hosts (2026-11-30)
-- site_connections gains the GitHub repository we may open pull requests on.
-- site_changes records every change the agent prepares as a pull request, and
-- what happened to it (merged, checked live). No tokens are stored here: the
-- GitHub token lives only in Vercel. INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

alter table site_connections add column if not exists github_repo text
  check (github_repo is null or github_repo ~ '^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$');
alter table site_connections add column if not exists github_branch text not null default 'main';
alter table site_connections add column if not exists github_status text not null default 'untested'
  check (github_status in ('untested', 'ok', 'failed'));
alter table site_connections add column if not exists github_checked_at timestamp with time zone;
alter table site_connections add column if not exists github_detail text;

create table if not exists site_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  agent_run_id uuid references agent_runs(id) on delete set null,

  task_type text not null,
  page_url text not null,
  file_path text not null,
  before_text text,
  after_text text not null,

  branch text not null,
  pr_number integer not null,
  pr_url text not null,
  status text not null default 'pr_open'
    check (status in ('pr_open', 'merged', 'closed', 'verified', 'not_live')),
  status_detail text,

  -- The preview: a copy of the live site with this change on it, built by Vercel
  preview_url text,
  preview_sha text,
  preview_checked_at timestamp with time zone,

  created_by text,
  published_by text,
  published_at timestamp with time zone,
  merged_at timestamp with time zone,
  verified_at timestamp with time zone
);

create index if not exists idx_site_changes_client on site_changes(scramble_user_id, created_at desc);
create index if not exists idx_site_changes_run on site_changes(agent_run_id);

alter table site_changes enable row level security;
revoke all on table site_changes from anon, authenticated;
