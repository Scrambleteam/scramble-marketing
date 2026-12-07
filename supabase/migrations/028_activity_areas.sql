-- Activity timeline covers every tab (2026-12-07)
-- Updates from SEO, Keywords, Backlinks and Audit are written to client_notes as
-- 'system' entries tagged with the area they came from, so the Activity tab can
-- show and filter them. Notes the team writes by hand have no area.

alter table client_notes add column if not exists area text
  check (area is null or area in ('seo', 'keywords', 'backlinks', 'audit'));

create index if not exists idx_client_notes_client_area on client_notes(scramble_user_id, area, created_at desc);

-- Applied 2026-12-07. A one-off backfill then copied 46 past updates into the
-- timeline (keyword decisions, listing statuses, detail approvals, prospect
-- research and decisions, recorded links going live or lost, audits and SEO
-- status changes), each dated when it happened and credited to who did it.
