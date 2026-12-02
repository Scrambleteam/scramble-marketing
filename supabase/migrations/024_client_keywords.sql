-- Keywords tab (2026-12-01)
-- The team's decisions about which searches each client's pages should target,
-- plus searches the agent or the team suggested. Search Console numbers and
-- search volumes are NOT stored here: they are fetched when the tab loads.
-- INTERNAL ONLY; service role only. Nothing here is shown to clients.
-- NOT YET APPLIED: pending review.

create table if not exists client_keywords (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default now(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,

  keyword text not null,
  source text not null default 'search_console' check (source in ('search_console', 'suggested', 'manual')),
  status text not null default 'candidate' check (status in ('candidate', 'approved', 'rejected')),
  -- The page this search should be targeted by (a URL), when the team has chosen one
  target_page text,
  -- Why the agent suggested it (suggested keywords only)
  reason text,

  created_by text,
  decided_by text,
  decided_at timestamp with time zone,

  unique (scramble_user_id, keyword)
);

create index if not exists idx_client_keywords_client on client_keywords(scramble_user_id, status);

alter table client_keywords enable row level security;
revoke all on table client_keywords from anon, authenticated;
