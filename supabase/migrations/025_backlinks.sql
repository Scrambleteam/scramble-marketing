-- Backlinks worker, phase 0 (2026-12-02)
-- One set of business details per client (name, address, phone and the rest),
-- approved by the team and copied identically to every directory, and the status of
-- each directory listing. The directory list itself lives in code
-- (lib/backlinks/directories.ts). INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

create table if not exists client_listing_profiles (
  scramble_user_id uuid primary key references scramble_users(id) on delete cascade,
  details jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamp with time zone not null default now(),
  -- Cleared whenever the details change, so nothing is submitted from unapproved details
  approved_by text,
  approved_at timestamp with time zone
);

create table if not exists client_listings (
  id uuid primary key default gen_random_uuid(),
  scramble_user_id uuid not null references scramble_users(id) on delete cascade,
  directory text not null,
  status text not null default 'not_started'
    check (status in ('not_started', 'in_progress', 'submitted', 'verifying', 'live', 'not_suitable')),
  listing_url text,
  note text,
  updated_by text,
  updated_at timestamp with time zone not null default now(),
  -- Filled in by the weekly check (a later phase)
  last_checked_at timestamp with time zone,
  check_result text,
  unique (scramble_user_id, directory)
);

create index if not exists idx_client_listings_client on client_listings(scramble_user_id);

alter table client_listing_profiles enable row level security;
alter table client_listings enable row level security;
revoke all on table client_listing_profiles from anon, authenticated;
revoke all on table client_listings from anon, authenticated;
