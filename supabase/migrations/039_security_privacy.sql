-- Security and privacy hardening (2027-01-02). Safe on live data: it adds
-- tables, triggers and functions, tightens permissions and copies existing AI
-- costs into a ledger. No existing rows are changed or removed, except that
-- any cold-call prospect already matching the new do-not-contact list
-- (empty at first) would be marked do-not-call.

------------------------------------------------------------------------------
-- 1. Clients can no longer change their own billing fields.
-- The browser never writes scramble_users directly (every change goes through
-- server routes), so signed-in users keep read access to their own row only.
------------------------------------------------------------------------------
revoke insert, update, delete, truncate, references, trigger on public.scramble_users from anon, authenticated;
revoke all on public.scramble_users from anon;
grant select on public.scramble_users to authenticated;
drop policy if exists "Users insert own profile" on public.scramble_users;
drop policy if exists "Users update own profile" on public.scramble_users;

------------------------------------------------------------------------------
-- 2. AI spend ledger: one row per billed Claude call, including failed
-- parses, retries and redrafts. No link to clients, so deleting a client,
-- run or report never lowers the month's total. Rows can't be changed or
-- deleted, even by the server.
------------------------------------------------------------------------------
create table if not exists public.ai_usage_ledger (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  source text not null,              -- e.g. agent_run, report_draft, backlink_research
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  extra_usd numeric(10,4) not null default 0,   -- e.g. web searches
  cost_usd numeric(10,4) not null,
  ref text                           -- run/report id, for reference only
);
alter table public.ai_usage_ledger enable row level security;
revoke all on public.ai_usage_ledger from anon, authenticated;
create index if not exists idx_ai_usage_ledger_created on public.ai_usage_ledger(created_at);

create or replace function public.ai_usage_ledger_append_only()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'The AI spend ledger is append-only' using errcode = 'P0001';
end;
$$;
drop trigger if exists trg_ai_usage_ledger_append_only on public.ai_usage_ledger;
create trigger trg_ai_usage_ledger_append_only
  before update or delete on public.ai_usage_ledger
  for each row execute function public.ai_usage_ledger_append_only();

-- Carry over what has already been spent (once only)
insert into public.ai_usage_ledger (created_at, source, model, input_tokens, output_tokens, cost_usd, ref)
select created_at, 'agent_run', model, coalesce(input_tokens,0), coalesce(output_tokens,0), cost_usd, 'backfill:' || id
from public.agent_runs where coalesce(cost_usd,0) > 0
  and not exists (select 1 from public.ai_usage_ledger l where l.ref = 'backfill:' || agent_runs.id);
insert into public.ai_usage_ledger (created_at, source, model, cost_usd, ref)
select created_at, 'agent_feedback', 'unknown', cost_usd, 'backfill:' || id
from public.agent_feedback where coalesce(cost_usd,0) > 0
  and not exists (select 1 from public.ai_usage_ledger l where l.ref = 'backfill:' || agent_feedback.id);
insert into public.ai_usage_ledger (created_at, source, model, cost_usd, ref)
select created_at, 'backlink_' || kind, model, cost_usd, 'backfill:' || id
from public.backlink_agent_runs where coalesce(cost_usd,0) > 0
  and not exists (select 1 from public.ai_usage_ledger l where l.ref = 'backfill:' || backlink_agent_runs.id);
insert into public.ai_usage_ledger (created_at, source, model, cost_usd, ref)
select coalesce(generated_at, now()), 'report_draft', 'unknown', cost_usd, 'backfill:' || id
from public.monthly_reports where coalesce(cost_usd,0) > 0
  and not exists (select 1 from public.ai_usage_ledger l where l.ref = 'backfill:' || monthly_reports.id);

------------------------------------------------------------------------------
-- 3. Rate limits for public forms. Only a salted hash of the visitor's IP is
-- kept, and only for a day. The check and the count happen in one step, so
-- two requests at once can't both slip under the limit.
------------------------------------------------------------------------------
create table if not exists public.rate_limit_hits (
  id bigint generated always as identity primary key,
  bucket text not null,
  key_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;
create index if not exists idx_rate_limit_hits_lookup on public.rate_limit_hits(bucket, key_hash, created_at);

create or replace function public.take_rate_limit(p_bucket text, p_key_hash text, p_window_seconds int, p_max int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtext(p_bucket || ':' || p_key_hash));
  delete from rate_limit_hits where created_at < now() - interval '1 day';
  select count(*) into v_count from rate_limit_hits
   where bucket = p_bucket and key_hash = p_key_hash and created_at > now() - make_interval(secs => p_window_seconds);
  if v_count >= p_max then
    return false;
  end if;
  insert into rate_limit_hits(bucket, key_hash) values (p_bucket, p_key_hash);
  return true;
end;
$$;
revoke all on function public.take_rate_limit(text, text, int, int) from public, anon, authenticated;
grant execute on function public.take_rate_limit(text, text, int, int) to service_role;

------------------------------------------------------------------------------
-- 4. Do-not-contact list. Kept separately from prospects, so it survives a
-- prospect being deleted or re-imported. Matching is on phone (digits,
-- UK 0-form), website domain or email. Enforced in the database, so every
-- route that works from prospects or outreach respects it.
------------------------------------------------------------------------------
create table if not exists public.do_not_contact (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  phone_norm text,
  domain text,
  email text,
  business_name text,
  reason text not null,
  added_by text not null,
  constraint do_not_contact_has_key check (phone_norm is not null or domain is not null or email is not null)
);
alter table public.do_not_contact enable row level security;
revoke all on public.do_not_contact from anon, authenticated;
create unique index if not exists uq_dnc_phone on public.do_not_contact(phone_norm) where phone_norm is not null;
create unique index if not exists uq_dnc_domain on public.do_not_contact(domain) where domain is not null;
create unique index if not exists uq_dnc_email on public.do_not_contact(lower(email)) where email is not null;

create or replace function public.is_do_not_contact(p_phone_norm text, p_domain text, p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from do_not_contact d
    where (p_phone_norm is not null and d.phone_norm = p_phone_norm)
       or (p_domain is not null and d.domain = lower(p_domain))
       or (p_email is not null and lower(d.email) = lower(p_email))
  );
$$;
revoke all on function public.is_do_not_contact(text, text, text) from public, anon, authenticated;
grant execute on function public.is_do_not_contact(text, text, text) to service_role;

-- A prospect on the list is do-not-call whenever it's added or its details change
create or replace function public.caller_prospect_dnc_screening()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('new', 'no_answer', 'callback', 'not_interested')
     and public.is_do_not_contact(new.phone_norm, new.domain, new.email) then
    new.status := 'dnc';
    new.dnc_reason := 'On Scramble do-not-contact list';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_caller_prospect_dnc_screening on public.caller_prospects;
create trigger trg_caller_prospect_dnc_screening
  before insert or update of phone_norm, domain, email, status on public.caller_prospects
  for each row execute function public.caller_prospect_dnc_screening();

-- A caller marking "don't call again" adds the business to the list
-- (a TPS/CTPS listing is not added: that register is checked separately)
create or replace function public.caller_prospect_dnc_record()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'dnc' and (tg_op = 'INSERT' or old.status is distinct from 'dnc')
     and coalesce(new.dnc_reason, '') not like 'On TPS/CTPS%'
     and coalesce(new.dnc_reason, '') <> 'On Scramble do-not-contact list'
     and (new.phone_norm is not null or new.domain is not null or new.email is not null) then
    insert into do_not_contact (phone_norm, domain, email, business_name, reason, added_by)
    values (new.phone_norm, new.domain, new.email, new.business_name,
            coalesce(nullif(new.dnc_reason, ''), 'Asked not to be contacted'), 'Cold calling')
    on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_caller_prospect_dnc_record on public.caller_prospects;
create trigger trg_caller_prospect_dnc_record
  after insert or update of status on public.caller_prospects
  for each row execute function public.caller_prospect_dnc_record();

-- Adding someone to the list stops calls to any prospect that matches
create or replace function public.do_not_contact_apply()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update caller_prospects p
     set status = 'dnc', dnc_reason = 'On Scramble do-not-contact list', updated_at = now()
   where p.status in ('new', 'no_answer', 'callback', 'not_interested')
     and ((new.phone_norm is not null and p.phone_norm = new.phone_norm)
       or (new.domain is not null and p.domain = new.domain)
       or (new.email is not null and lower(p.email) = lower(new.email)));
  return new;
end;
$$;
drop trigger if exists trg_do_not_contact_apply on public.do_not_contact;
create trigger trg_do_not_contact_apply
  after insert on public.do_not_contact
  for each row execute function public.do_not_contact_apply();

-- Backlink outreach can't be drafted to a site on the list
create or replace function public.client_outreach_dnc_block()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_do_not_contact(null, new.site_domain, null) then
    raise exception 'This site is on the do-not-contact list' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_client_outreach_dnc_block on public.client_outreach;
create trigger trg_client_outreach_dnc_block
  before insert or update of site_domain on public.client_outreach
  for each row execute function public.client_outreach_dnc_block();

-- Trigger functions are not callable through the API
revoke all on function public.caller_prospect_dnc_screening() from public, anon, authenticated;
revoke all on function public.caller_prospect_dnc_record() from public, anon, authenticated;
revoke all on function public.do_not_contact_apply() from public, anon, authenticated;
revoke all on function public.client_outreach_dnc_block() from public, anon, authenticated;
revoke all on function public.ai_usage_ledger_append_only() from public, anon, authenticated;

-- Businesses callers have already marked "don't call again" go on the list
insert into public.do_not_contact (phone_norm, domain, email, business_name, reason, added_by)
select distinct on (coalesce(phone_norm, domain, email)) phone_norm, domain, email, business_name,
       coalesce(nullif(dnc_reason, ''), 'Asked not to be contacted'), 'Cold calling (carried over)'
from public.caller_prospects
where status = 'dnc'
  and coalesce(dnc_reason, '') not like 'On TPS/CTPS%'
  and coalesce(dnc_reason, '') <> 'On Scramble do-not-contact list'
  and (phone_norm is not null or domain is not null or email is not null)
on conflict do nothing;
