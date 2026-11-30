-- Website connection per client (2026-11-30)
-- Records what we know about a client's website and how far we can work on it:
--   not_set_up: we have no way to change the site (the agent can only suggest)
--   manual:     we have our own login (invited by the client); the team applies changes by hand
--   connected:  reserved for the day a connector lets the agent apply approved changes
-- No passwords or keys are stored here. INTERNAL ONLY; service role only.
-- NOT YET APPLIED: pending review.

create table if not exists site_connections (
  scramble_user_id uuid primary key references scramble_users(id) on delete cascade,
  updated_at timestamp with time zone not null default now(),
  updated_by text,

  platform text not null default 'unknown'
    check (platform in ('unknown', 'wordpress', 'shopify', 'webflow', 'wix', 'squarespace', 'scramble_hosted', 'custom', 'other')),
  mode text not null default 'not_set_up' check (mode in ('not_set_up', 'manual', 'connected')),
  site_url text,
  notes text check (notes is null or char_length(notes) <= 2000),

  detected_platform text,
  detected_at timestamp with time zone
);

alter table site_connections enable row level security;
revoke all on table site_connections from anon, authenticated;
