/**
 * Server-only: one-way sync of team tasks to the Scramble Google Calendar.
 *
 * Uses the agency Google connection. Each task with a due date becomes an
 * all-day event on the chosen calendar; done tasks keep their event with a
 * tick in the title; undated or deleted tasks have their event removed.
 * Sync never blocks or fails a task change: errors are logged and the next
 * change (or "Sync now") puts things right.
 */

import { createAdminSupabaseClient } from "./supabase";
import { describeGoogleError, getAgencyAccessToken } from "./google-agency";

const API = "https://www.googleapis.com/calendar/v3";
export const CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events",
];

export interface CalendarSettings {
  connected: boolean;
  accountEmail: string | null;
  hasScope: boolean;
  calendarId: string | null;
  calendarName: string | null;
}

export interface SyncableTask {
  id: string;
  title: string;
  owner: string | null;
  due_date: string | null;
  done: boolean;
  source?: string | null;
  gcal_event_id?: string | null;
  scramble_users?: { company_name: string } | { company_name: string }[] | null;
}

export async function getCalendarSettings(): Promise<CalendarSettings> {
  const { data } = await createAdminSupabaseClient()
    .from("agency_google_connection")
    .select("google_account_email, granted_scopes, calendar_id, calendar_name")
    .eq("provider", "google")
    .maybeSingle();
  const scopes = (data?.granted_scopes ?? "").split(" ");
  return {
    connected: !!data,
    accountEmail: data?.google_account_email ?? null,
    hasScope: CALENDAR_SCOPES.every((s) => scopes.includes(s)),
    calendarId: data?.calendar_id ?? null,
    calendarName: data?.calendar_name ?? null,
  };
}

async function gcal(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAgencyAccessToken();
  return fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    cache: "no-store",
  });
}

async function fail(res: Response): Promise<never> {
  const body = await res.json().catch(() => null);
  throw new Error(`Google Calendar ${res.status}: ${describeGoogleError(body, res.statusText)}`);
}

/** Calendars the agency account can add events to */
export async function listWritableCalendars(): Promise<{ id: string; name: string; primary: boolean }[]> {
  const res = await gcal("/users/me/calendarList?minAccessRole=writer&maxResults=250");
  if (!res.ok) await fail(res);
  const data = (await res.json()) as { items?: { id: string; summary: string; summaryOverride?: string; primary?: boolean }[] };
  return (data.items ?? []).map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, primary: !!c.primary }));
}

export async function setCalendar(calendarId: string, calendarName: string) {
  await createAdminSupabaseClient()
    .from("agency_google_connection")
    .update({ calendar_id: calendarId, calendar_name: calendarName })
    .eq("provider", "google");
}

function nextDay(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function eventBody(t: SyncableTask) {
  const client = Array.isArray(t.scramble_users) ? t.scramble_users[0]?.company_name : t.scramble_users?.company_name;
  const who = t.owner ?? "Team";
  return {
    summary: `${t.done ? "✓ " : ""}${t.title} (${who})`,
    description: [client ? `Client: ${client}` : null, `Owner: ${who}`, t.done ? "Done" : "To do", "", "From the Scramble team app. Edit the task there, not here."]
      .filter((l) => l !== null)
      .join("\n"),
    start: { date: t.due_date },
    end: { date: nextDay(t.due_date as string) },
    transparency: "transparent", // all-day tasks don't block the day as busy
    extendedProperties: { private: { scrambleTaskId: t.id } },
  };
}

async function saveEventId(taskId: string, eventId: string | null) {
  await createAdminSupabaseClient().from("team_tasks").update({ gcal_event_id: eventId }).eq("id", taskId);
}

/**
 * Bring one task's calendar event in line with the task. Pass deleted=true
 * when the task itself was deleted. Returns false if calendar sync is off.
 */
export async function syncTaskToCalendar(t: SyncableTask, opts: { deleted?: boolean; settings?: CalendarSettings } = {}): Promise<boolean> {
  // Discovery calls have their own timed event (see createDiscoveryEvent)
  if (t.source === "discovery_call") return false;
  const settings = opts.settings ?? (await getCalendarSettings());
  if (!settings.connected || !settings.hasScope || !settings.calendarId) return false;
  const cal = encodeURIComponent(settings.calendarId);
  const eventId = t.gcal_event_id ?? null;

  // No date (or deleted): remove any event
  if (opts.deleted || !t.due_date) {
    if (eventId) {
      const res = await gcal(`/calendars/${cal}/events/${encodeURIComponent(eventId)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404 && res.status !== 410) await fail(res);
      if (!opts.deleted) await saveEventId(t.id, null);
    }
    return true;
  }

  const body = JSON.stringify(eventBody(t));
  if (eventId) {
    const res = await gcal(`/calendars/${cal}/events/${encodeURIComponent(eventId)}`, { method: "PUT", body });
    if (res.ok) return true;
    // Event was removed in Google, or the calendar changed: create a new one
    if (res.status !== 404 && res.status !== 410) await fail(res);
  }
  const res = await gcal(`/calendars/${cal}/events`, { method: "POST", body });
  if (!res.ok) await fail(res);
  const created = (await res.json()) as { id: string };
  await saveEventId(t.id, created.id);
  return true;
}

/** Safe wrapper for task routes: never throws */
export async function syncTaskQuietly(t: SyncableTask, opts: { deleted?: boolean } = {}) {
  try {
    await syncTaskToCalendar(t, opts);
  } catch (e) {
    console.error("[calendar sync]", t.id, e instanceof Error ? e.message : e);
  }
}

/**
 * Sync every dated task from 30 days ago onwards (and clear events for
 * tasks that lost their date). Used after choosing a calendar and by
 * "Sync now". When the calendar changed, old event ids are dropped first so
 * events are created on the new calendar.
 */
export async function syncAllTasks(opts: { calendarChanged?: boolean } = {}): Promise<{ synced: number; failed: number }> {
  const settings = await getCalendarSettings();
  if (!settings.connected || !settings.hasScope || !settings.calendarId) return { synced: 0, failed: 0 };
  const supabase = createAdminSupabaseClient();
  if (opts.calendarChanged)
    await supabase.from("team_tasks").update({ gcal_event_id: null }).not("gcal_event_id", "is", null).neq("source", "discovery_call");

  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const { data } = await supabase
    .from("team_tasks")
    .select("id, title, owner, due_date, done, source, gcal_event_id, scramble_users(company_name)")
    .or(`due_date.gte.${since},gcal_event_id.not.is.null`)
    .neq("source", "discovery_call")
    .limit(1000);

  let synced = 0;
  let failed = 0;
  for (const t of (data ?? []) as SyncableTask[]) {
    try {
      await syncTaskToCalendar(t, { settings });
      synced++;
    } catch (e) {
      failed++;
      console.error("[calendar sync all]", t.id, e instanceof Error ? e.message : e);
    }
  }
  return { synced, failed };
}

// ─── Discovery calls (cold callers) ─────────────────────────────────────────

export interface BusyTime {
  start: number; // epoch ms
  end: number;
  /** Who it is for, when the event names exactly one of the team; null = treat as busy for both */
  owner: string | null;
}

/**
 * Timed, busy events on the team calendar between two instants. Server only:
 * titles are read to tell whose event it is, and are never returned to callers.
 * All-day task events are "transparent" and never count.
 */
export async function listBusyTimes(from: Date, to: Date, team: readonly string[]): Promise<BusyTime[]> {
  const settings = await getCalendarSettings();
  if (!settings.connected || !settings.hasScope || !settings.calendarId) return [];
  const cal = encodeURIComponent(settings.calendarId);
  const out: BusyTime[] = [];
  let pageToken = "";
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: "true",
      maxResults: "250",
      fields: "nextPageToken,items(status,transparency,summary,start,end)",
    });
    if (pageToken) q.set("pageToken", pageToken);
    const res = await gcal(`/calendars/${cal}/events?${q}`);
    if (!res.ok) await fail(res);
    const data = (await res.json()) as {
      nextPageToken?: string;
      items?: { status?: string; transparency?: string; summary?: string; start?: { dateTime?: string }; end?: { dateTime?: string } }[];
    };
    for (const e of data.items ?? []) {
      if (e.status === "cancelled" || e.transparency === "transparent" || !e.start?.dateTime || !e.end?.dateTime) continue;
      const named = team.filter((m) => new RegExp(`\\b${m}\\b`, "i").test(e.summary ?? ""));
      out.push({ start: Date.parse(e.start.dateTime), end: Date.parse(e.end.dateTime), owner: named.length === 1 ? named[0] : null });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return out;
}

/** Add a booked discovery call as a timed (busy) event. Returns the event id, or null if calendar sync is off. */
export async function createDiscoveryEvent(b: {
  bookingId: string;
  owner: string;
  start: Date;
  end: Date;
  business: string;
  contact: string | null;
  phone: string | null;
}): Promise<string | null> {
  const settings = await getCalendarSettings();
  if (!settings.connected || !settings.hasScope || !settings.calendarId) return null;
  const cal = encodeURIComponent(settings.calendarId);
  const res = await gcal(`/calendars/${cal}/events`, {
    method: "POST",
    body: JSON.stringify({
      summary: `Discovery call: ${b.contact ? `${b.contact}, ` : ""}${b.business} (${b.owner})`,
      description: [b.phone ? `Phone: ${b.phone}` : null, `With: ${b.owner}`, "", "Booked by a Scramble caller from the team app."]
        .filter((l) => l !== null)
        .join("\n"),
      start: { dateTime: b.start.toISOString(), timeZone: "Europe/London" },
      end: { dateTime: b.end.toISOString(), timeZone: "Europe/London" },
      extendedProperties: { private: { scrambleBookingId: b.bookingId } },
    }),
  });
  if (!res.ok) await fail(res);
  return ((await res.json()) as { id: string }).id;
}
