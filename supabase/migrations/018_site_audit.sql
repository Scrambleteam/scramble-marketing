-- Website audit (2026-11-30)
-- The audit crawler fetches a client's own website, checks it, and keeps the
-- result: one row per audit run, plus one row per page seen. Findings are also
-- posted to the worker inbox (seo_suggestions, kind 'technical'). INTERNAL ONLY;
-- service role only.
-- NOT YET APPLIED: pending review.

create table if not exists site_audits (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,

  start_url text not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  started_at timestamp with time zone not null default now(),
  finished_at timestamp with time zone,
  pages_crawled integer not null default 0,
  truncated boolean not null default false,
  summary jsonb not null default '{}'::jsonb,
  findings jsonb not null default '[]'::jsonb,
  error text,
  run_by text
);

create index if not exists idx_site_audits_client on site_audits(scramble_user_id, started_at desc);

create table if not exists site_audit_pages (
  audit_id uuid not null references site_audits(id) on delete cascade,
  url text not null,
  status integer,
  final_url text,
  redirect_hops integer not null default 0,
  response_ms integer,
  title text,
  meta_description text,
  h1 jsonb not null default '[]'::jsonb,
  canonical text,
  noindex boolean not null default false,
  word_count integer,
  images_total integer,
  images_no_alt integer,
  primary key (audit_id, url)
);

alter table site_audits enable row level security;
alter table site_audit_pages enable row level security;
revoke all on table site_audits from anon, authenticated;
revoke all on table site_audit_pages from anon, authenticated;

-- Audit findings are posted to the inbox as a new kind of suggestion
alter table seo_suggestions drop constraint if exists seo_suggestions_kind_check;
alter table seo_suggestions
  add constraint seo_suggestions_kind_check
  check (kind in ('near_page_one', 'low_ctr', 'declining', 'low_engagement', 'technical'));
