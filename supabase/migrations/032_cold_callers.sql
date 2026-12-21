-- Cold callers (2026-12-21)
--
-- Freelance appointment-setters who ring scored local prospects and book
-- free discovery calls with Herbie or Gabriel. INTERNAL: none of these
-- tables are read by the client portal or monthly reports.
--
-- Access model:
--   * The app reads and writes through server routes with the service-role
--     key, which re-check the caller's role on every request.
--   * RLS is a second lock: a signed-in caller (app_metadata.role = 'caller',
--     set server-side only) can read only their own rows, insert only their
--     own call logs, and can never change commissions. Everything else stays
--     closed to them, as before.

-- ─── Callers ────────────────────────────────────────────────────────────────
create table if not exists callers (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  email text not null unique,
  status text not null default 'invited' check (status in ('invited', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  created_by text
);

-- ─── Helper: is the signed-in user a caller whose access is on? ─────────────────────────────────────
create or replace function public.is_active_caller()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'caller'
     and exists (select 1 from callers where id = auth.uid() and status <> 'disabled');
$$;

-- ─── Prospects (imported from Client Scout) ─────────────────────────────────
create table if not exists caller_prospects (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  business_name text not null check (char_length(business_name) between 1 and 200),
  contact_name text,
  town text,
  score integer,
  phone text,
  phone_norm text,            -- digits only, UK numbers as 0xxxxxxxxxx
  website text,
  domain text,                -- lower-case host without www.
  hook text,                  -- one-line observation for the opener
  tps_status text not null default 'unchecked' check (tps_status in ('unchecked', 'clear', 'listed')),

  assigned_caller_id uuid references callers(id) on delete set null,
  status text not null default 'new'
    check (status in ('new', 'no_answer', 'callback', 'not_interested', 'booked', 'dnc', 'signed')),
  callback_at timestamptz,
  last_called_at timestamptz,
  call_count integer not null default 0,
  dnc_reason text,

  scramble_user_id uuid references scramble_users(id) on delete set null, -- set when they sign
  import_batch text
);

create unique index if not exists uq_caller_prospects_phone on caller_prospects(phone_norm) where phone_norm is not null;
create unique index if not exists uq_caller_prospects_domain on caller_prospects(domain) where domain is not null;
create index if not exists idx_caller_prospects_queue on caller_prospects(assigned_caller_id, status);

-- ─── Call log (also the internal activity log for cold calling) ─────────────
create table if not exists call_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  caller_id uuid not null references callers(id) on delete cascade,
  prospect_id uuid not null references caller_prospects(id) on delete cascade,
  outcome text not null check (outcome in ('no_answer', 'not_interested', 'booked', 'callback', 'dnc')),
  callback_at timestamptz,
  note text check (note is null or char_length(note) <= 500)
);

create index if not exists idx_call_logs_caller on call_logs(caller_id, created_at desc);
create index if not exists idx_call_logs_prospect on call_logs(prospect_id, created_at desc);

-- ─── Discovery-call windows and bookings ────────────────────────────────────
create table if not exists discovery_windows (
  id uuid primary key default gen_random_uuid(),
  owner text not null check (owner in ('Herbie', 'Gabriel')),
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = Monday
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);

create table if not exists discovery_bookings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  prospect_id uuid not null references caller_prospects(id) on delete cascade,
  caller_id uuid references callers(id) on delete set null,
  owner text not null check (owner in ('Herbie', 'Gabriel')),
  slot_start timestamptz not null,
  slot_end timestamptz not null,
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  gcal_event_id text,
  task_id uuid references team_tasks(id) on delete set null
);

-- Two callers can never hold the same person's slot
create unique index if not exists uq_discovery_slot on discovery_bookings(owner, slot_start) where status = 'booked';

-- ─── Commissions (£100 per signed client) ───────────────────────────────────
create table if not exists caller_commissions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  caller_id uuid not null references callers(id) on delete cascade,
  prospect_id uuid not null unique references caller_prospects(id) on delete cascade,
  booking_id uuid references discovery_bookings(id) on delete set null,
  amount_pence integer not null default 10000,
  status text not null default 'pending' check (status in ('pending', 'earned', 'void')),
  attribution_ends_at timestamptz not null,
  scramble_user_id uuid references scramble_users(id) on delete set null,
  cleared_at timestamptz,
  cleared_by text,
  note text
);

create index if not exists idx_caller_commissions_caller on caller_commissions(caller_id, status);

-- ─── Discovery calls show up as team tasks, without the all-day sync ────────
alter table team_tasks drop constraint if exists team_tasks_source_check;
alter table team_tasks add constraint team_tasks_source_check
  check (source in ('manual', 'suggestion', 'discovery_call'));

-- ─── RLS ────────────────────────────────────────────────────────────────────
alter table callers enable row level security;
alter table caller_prospects enable row level security;
alter table call_logs enable row level security;
alter table discovery_windows enable row level security;
alter table discovery_bookings enable row level security;
alter table caller_commissions enable row level security;

revoke all on table callers, caller_prospects, call_logs, discovery_windows, discovery_bookings, caller_commissions from anon, authenticated;

grant select on table callers to authenticated;
grant select on table caller_prospects to authenticated;
grant select, insert on table call_logs to authenticated;
grant select on table caller_commissions to authenticated;

create policy "Callers read themselves" on callers
  for select to authenticated using (id = auth.uid() and public.is_active_caller());

create policy "Callers read their assigned prospects" on caller_prospects
  for select to authenticated using (assigned_caller_id = auth.uid() and public.is_active_caller());

create policy "Callers read their own call logs" on call_logs
  for select to authenticated using (caller_id = auth.uid() and public.is_active_caller());

create policy "Callers log their own calls" on call_logs
  for insert to authenticated with check (
    caller_id = auth.uid()
    and public.is_active_caller()
    and exists (select 1 from caller_prospects p where p.id = prospect_id and p.assigned_caller_id = auth.uid())
  );

create policy "Callers read their own commissions" on caller_commissions
  for select to authenticated using (caller_id = auth.uid() and public.is_active_caller());

-- Callers must never become "clients": block them from creating a client profile
drop policy if exists "Users insert own profile" on scramble_users;
create policy "Users insert own profile" on scramble_users
  for insert with check (
    auth.uid() = auth_user_id
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'caller'
  );

revoke execute on function public.is_active_caller() from anon;
