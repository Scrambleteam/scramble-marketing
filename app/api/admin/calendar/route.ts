import { NextRequest, NextResponse } from "next/server";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { getCalendarSettings, listWritableCalendars, setCalendar, syncAllTasks } from "@/lib/google-calendar";

export const maxDuration = 60;

/**
 * GET /api/admin/calendar
 * Admin only. Calendar sync status and the calendars the agency account can write to.
 */
export async function GET(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const settings = await getCalendarSettings();
  let calendars: Awaited<ReturnType<typeof listWritableCalendars>> = [];
  let error: string | null = null;
  if (settings.connected && settings.hasScope) {
    try {
      calendars = await listWritableCalendars();
    } catch (e) {
      error = e instanceof Error ? e.message : "Couldn't list calendars";
    }
  }
  return NextResponse.json({ ...settings, calendars, error });
}

/**
 * PUT /api/admin/calendar  Body: { calendarId }
 * Admin only. Choose the calendar, then sync every current task onto it.
 */
export async function PUT(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => null);
  const calendarId = typeof body?.calendarId === "string" ? body.calendarId : "";
  const settings = await getCalendarSettings();
  if (!settings.connected || !settings.hasScope) return NextResponse.json({ error: "Reconnect Google first to allow calendar access" }, { status: 400 });
  const cal = (await listWritableCalendars()).find((c) => c.id === calendarId);
  if (!cal) return NextResponse.json({ error: "Calendar not found" }, { status: 400 });
  await setCalendar(cal.id, cal.name);
  const result = await syncAllTasks({ calendarChanged: settings.calendarId !== cal.id });
  return NextResponse.json({ calendarId: cal.id, calendarName: cal.name, ...result });
}

/** POST /api/admin/calendar: "Sync now", re-syncs every current task. Admin only. */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  return NextResponse.json(await syncAllTasks());
}
