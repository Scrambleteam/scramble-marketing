-- Cold callers: A/B/C tiers, TPS + CTPS screening with a 28-day re-check,
-- and the full Client Scout columns for call prep (2026-12-21).
-- INTERNAL ONLY. (033 is left for the separate client-profile security fix.)

alter table caller_prospects
  add column if not exists tier text check (tier is null or tier in ('A', 'B', 'C')),
  add column if not exists ctps_status text not null default 'unchecked' check (ctps_status in ('unchecked', 'clear', 'listed')),
  add column if not exists tps_checked_at timestamptz,
  -- Client Scout detail (score = score_total)
  add column if not exists category text,
  add column if not exists email text,
  add column if not exists address text,
  add column if not exists google_profile_url text,
  add column if not exists legal_form text,
  add column if not exists pecr_flag text,
  add column if not exists score_seo integer,
  add column if not exists score_content integer,
  add column if not exists score_outreach integer,
  add column if not exists score_ads integer,
  add column if not exists fit_reason text,
  add column if not exists evidence_notes text,
  add column if not exists date_checked text;

-- Tier from score_total where it wasn't given: A >= 65, B 50-64, C < 50
update caller_prospects
set tier = case when score >= 65 then 'A' when score >= 50 then 'B' else 'C' end
where tier is null and score is not null;

-- Anything already marked clear by a caller counted as both registers, checked then
update caller_prospects
set ctps_status = 'clear', tps_checked_at = coalesce(tps_checked_at, updated_at)
where tps_status = 'clear' and ctps_status = 'unchecked';

-- Listed on either register = do not call, whichever route set it
-- (a business that has already booked or signed keeps its status)
create or replace function public.caller_prospect_screening()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (new.tps_status = 'listed' or new.ctps_status = 'listed')
     and new.status in ('new', 'no_answer', 'callback', 'not_interested') then
    new.status := 'dnc';
    new.dnc_reason := coalesce(new.dnc_reason, 'On TPS/CTPS');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_caller_prospect_screening on caller_prospects;
create trigger trg_caller_prospect_screening
  before insert or update of tps_status, ctps_status on caller_prospects
  for each row execute function public.caller_prospect_screening();

create index if not exists idx_caller_prospects_tier on caller_prospects(assigned_caller_id, tier, score desc);
