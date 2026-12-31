-- Cold callers: a shared list (2026-12-30). INTERNAL ONLY.
--
-- A prospect with no assigned caller is now shared: every caller whose
-- access is on sees it and can work it, and what one caller logs (outcome,
-- callback, TPS/CTPS check, booking) is what everyone else sees, because it
-- is the same row. A prospect assigned to one caller (Move to / Split on the
-- admin page) stays on that caller's list only.
--
-- Each caller still sees only their own call tally and earnings
-- (call_logs and caller_commissions policies are unchanged).
--
-- Safe on live data: replaces two policies and adds one index. No rows change.

drop policy if exists "Callers read their assigned prospects" on caller_prospects;
drop policy if exists "Callers read their assigned or shared prospects" on caller_prospects;
create policy "Callers read their assigned or shared prospects" on caller_prospects
  for select to authenticated
  using ((assigned_caller_id = auth.uid() or assigned_caller_id is null) and public.is_active_caller());

drop policy if exists "Callers log their own calls" on call_logs;
create policy "Callers log their own calls" on call_logs
  for insert to authenticated with check (
    caller_id = auth.uid()
    and public.is_active_caller()
    and exists (
      select 1 from caller_prospects p
      where p.id = prospect_id and (p.assigned_caller_id = auth.uid() or p.assigned_caller_id is null)
    )
  );

-- Two callers can never both book the same business
create unique index if not exists uq_discovery_bookings_prospect
  on discovery_bookings(prospect_id) where status = 'booked';
