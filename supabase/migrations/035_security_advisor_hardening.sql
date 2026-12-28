-- Security advisor follow-up (Supabase warning of 22 Dec 2026, issue seen 20 Dec).
--
-- The critical "RLS disabled in public" finding was google_oauth_audit and
-- meta_oauth_audit (no RLS), alongside the "Allow all access" policies on
-- google_oauth_connections and meta_oauth_connections. 031 (applied 21 Dec)
-- already fixed both. This migration tightens what is left. No data changes.
--
-- 1. OAuth tables stay server-side only. 031 revoked every grant from anon and
--    authenticated, so the old per-user policies below never apply. Drop them
--    so nothing opens up again if a grant is ever restored by mistake.
--    (Only the service-role client in app/api/auth/meta/* and
--    lib/google-agency.ts touches these tables; it bypasses RLS.)
drop policy if exists "Users read own connections" on google_oauth_connections;
drop policy if exists "Users insert own connections" on google_oauth_connections;
drop policy if exists "Users update own connections" on google_oauth_connections;
drop policy if exists "Users delete own connections" on google_oauth_connections;
drop policy if exists "Users read own audit" on google_oauth_audit;

-- 2. Client report tables: clients only ever read their own rows
--    (app/reports/page.tsx reads weekly_reports in the browser; the
--    clients_read_* policies stay). Writes come from the service role.
--    Signed-out visitors need nothing, signed-in users need read only.
revoke all on table daily_metrics from anon;
revoke all on table weekly_reports from anon;
revoke insert, update, delete, truncate, references, trigger on table daily_metrics from authenticated;
revoke insert, update, delete, truncate, references, trigger on table weekly_reports from authenticated;

-- 3. is_active_caller() is only used inside cold-caller RLS policies for
--    signed-in users. Signed-out visitors don't need to call it.
revoke execute on function public.is_active_caller() from public, anon;
grant execute on function public.is_active_caller() to authenticated, service_role;
