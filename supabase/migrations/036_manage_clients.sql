-- Manage clients: admin-only account status (pause / resume) and an internal
-- admin log of who added, invited, paused, resumed or deleted a client.
--
-- Why a separate table: scramble_users.is_active belongs to billing (the Stripe
-- webhook overwrites it), and clients can update their own scramble_users row.
-- Pause status lives here instead, where only the server can read or write it.
--
-- INTERNAL ONLY. Never shown to clients or used in client_updates / reports.

create table if not exists client_accounts (
  scramble_user_id uuid primary key references scramble_users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'paused')),
  paused_at timestamptz,
  paused_by text,
  added_by text,            -- set when an admin added the client from Manage clients
  invited_at timestamptz,   -- last portal invite sent by an admin
  invited_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists client_admin_log (
  id uuid primary key default gen_random_uuid(),
  -- no foreign key on purpose: the entry outlives a deleted client
  scramble_user_id uuid,
  business_name text not null,
  action text not null check (action in ('added', 'invited', 'paused', 'resumed', 'deleted')),
  actor_email text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_client_admin_log_created on client_admin_log(created_at desc);
create index if not exists idx_client_admin_log_client on client_admin_log(scramble_user_id, created_at desc);

-- Server-only: RLS on, no policies, no grants for signed-out or signed-in users.
-- The service-role client used by the admin API routes bypasses RLS.
alter table client_accounts enable row level security;
alter table client_admin_log enable row level security;
revoke all on table client_accounts from anon, authenticated;
revoke all on table client_admin_log from anon, authenticated;

-- Is the signed-in client paused? Used by the client read policies below so a
-- paused client can't read reports straight from the database either.
create or replace function public.client_is_paused()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from client_accounts a
    join scramble_users u on u.id = a.scramble_user_id
    where a.status = 'paused'
      and (u.auth_user_id = auth.uid() or lower(u.email) = lower(auth.jwt() ->> 'email'))
  );
$$;
revoke execute on function public.client_is_paused() from public, anon;
grant execute on function public.client_is_paused() to authenticated, service_role;

-- Paused clients lose direct read access to their reports and their profile
drop policy if exists clients_read_reports on weekly_reports;
create policy clients_read_reports on weekly_reports for select to authenticated
  using (client_email = (auth.jwt() ->> 'email') and not public.client_is_paused());

drop policy if exists clients_read_metrics on daily_metrics;
create policy clients_read_metrics on daily_metrics for select to authenticated
  using (client_email = (auth.jwt() ->> 'email') and not public.client_is_paused());

drop policy if exists "Users read own profile" on scramble_users;
-- Same rules as before plus the pause check. Scoped to signed-in users so a
-- signed-out request still just sees nothing (it can't run client_is_paused).
create policy "Users read own profile" on scramble_users for select to authenticated
  using (auth.uid() = auth_user_id and not public.client_is_paused());

drop policy if exists "Users update own profile" on scramble_users;
create policy "Users update own profile" on scramble_users for update to authenticated
  using (auth.uid() = auth_user_id and not public.client_is_paused());

-- Every existing client starts as active
insert into client_accounts (scramble_user_id)
select id from scramble_users
on conflict (scramble_user_id) do nothing;
