-- Security fix: lock down the client OAuth tables.
--
-- 001 and 004 created google_oauth_connections and meta_oauth_connections
-- with an "Allow all access" policy (using true / with check true), and the
-- two audit tables with no RLS at all. With the public anon key (shipped in
-- every browser bundle) anyone could read or change clients' Google and Meta
-- access/refresh tokens through the REST API.
--
-- Only server routes use these tables, through the service-role client,
-- which bypasses RLS. So: drop the open policies, enable RLS everywhere and
-- revoke all access from anon and authenticated (same pattern as 013+).

drop policy if exists "Allow all access" on google_oauth_connections;
drop policy if exists "Allow all access" on meta_oauth_connections;

alter table google_oauth_connections enable row level security;
alter table google_oauth_audit enable row level security;
alter table meta_oauth_connections enable row level security;
alter table meta_oauth_audit enable row level security;

revoke all on table google_oauth_connections from anon, authenticated;
revoke all on table google_oauth_audit from anon, authenticated;
revoke all on table meta_oauth_connections from anon, authenticated;
revoke all on table meta_oauth_audit from anon, authenticated;
