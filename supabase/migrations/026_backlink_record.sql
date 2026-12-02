-- Backlinks worker, phase 1 (2026-12-02)
-- A record of every outreach attempt and every backlink, per client, and a daily
-- job that re-checks each link about once a week (live, lost, follow or nofollow,
-- anchor text). INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

-- Every approach to a site, whatever the outcome (Gabriel: record every attempt)
create table if not exists client_outreach (
  id uuid primary key default gen_random_uuid(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  site_url text not null,
  site_domain text not null,
  contact text,
  channel text not null default 'email'
    check (channel in ('email', 'form', 'phone', 'social', 'other')),
  pitch text,
  status text not null default 'drafted'
    check (status in ('drafted', 'sent', 'replied', 'won', 'declined', 'no_reply')),
  follow_ups integer not null default 0 check (follow_ups between 0 and 2),
  sent_at timestamp with time zone,
  last_contact_at timestamp with time zone,
  note text,
  created_by text,
  created_at timestamp with time zone not null default now(),
  updated_by text,
  updated_at timestamp with time zone not null default now()
);

create index if not exists idx_client_outreach_client on client_outreach(scramble_user_id, created_at desc);

-- Every link to the client's site that we know about, however it came about
create table if not exists client_backlinks (
  id uuid primary key default gen_random_uuid(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  -- The page the link is on
  source_url text not null,
  source_domain text not null,
  origin text not null check (origin in ('listing', 'outreach', 'earned', 'found', 'paid')),
  directory text,
  outreach_id uuid references client_outreach(id) on delete set null,
  quality text check (quality in ('high', 'medium', 'low')),
  -- 'pending' until the check first finds it; 'lost' once a live link has gone
  status text not null default 'pending' check (status in ('pending', 'live', 'lost')),
  -- Filled in by the check
  target_url text,
  anchor_text text,
  rel text check (rel in ('follow', 'nofollow', 'sponsored', 'ugc')),
  first_live_at timestamp with time zone,
  lost_at timestamp with time zone,
  last_checked_at timestamp with time zone,
  check_result text,
  -- Checks in a row where the page loaded but the link wasn't on it (2 = lost)
  misses integer not null default 0,
  note text,
  added_by text,
  created_at timestamp with time zone not null default now(),
  unique (scramble_user_id, source_url)
);

create index if not exists idx_client_backlinks_client on client_backlinks(scramble_user_id);
create index if not exists idx_client_backlinks_checked on client_backlinks(last_checked_at nulls first);

alter table client_outreach enable row level security;
alter table client_backlinks enable row level security;
revoke all on table client_outreach from anon, authenticated;
revoke all on table client_backlinks from anon, authenticated;

-- Daily at 06:15 UTC; each call re-checks links not checked in the last 7 days
select cron.schedule(
  'backlink-checks',
  '15 6 * * *',
  $$ select net.http_post(
       url := 'https://www.scramblemarketing.co.uk/api/cron/backlink-checks',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{}'::jsonb
     ); $$
);
