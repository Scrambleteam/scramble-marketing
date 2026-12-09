-- Team tasks -> Scramble Google Calendar (one-way sync).
-- The calendar is chosen in the team app and stored on the agency Google
-- connection; each dated task keeps the id of its all-day calendar event.
alter table team_tasks add column if not exists gcal_event_id text;
alter table agency_google_connection add column if not exists calendar_id text;
alter table agency_google_connection add column if not exists calendar_name text;
