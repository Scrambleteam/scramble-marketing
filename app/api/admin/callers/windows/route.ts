import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * PUT /api/admin/callers/windows  { windows: [{ owner, weekday (1 = Mon), start: "HH:MM", end: "HH:MM" }] }
 * Admin only. Replaces the weekly times Herbie and Gabriel can be booked for
 * discovery calls (UK time). Existing bookings are not touched.
 */
export async function PUT(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const list = Array.isArray(body.windows) ? body.windows : null;
  if (!list || list.length > 100) return NextResponse.json({ error: "Invalid windows" }, { status: 400 });

  const rows = [];
  for (const w of list) {
    const owner = String(w?.owner ?? "");
    const weekday = Number(w?.weekday);
    const start = String(w?.start ?? "");
    const end = String(w?.end ?? "");
    if (!(TEAM_MEMBERS as readonly string[]).includes(owner) || !(weekday >= 1 && weekday <= 7) || !TIME_RE.test(start) || !TIME_RE.test(end) || end <= start)
      return NextResponse.json({ error: "Each window needs a person, a day and a start before its end" }, { status: 400 });
    rows.push({ owner, weekday, start_time: start, end_time: end });
  }

  const supabase = createAdminSupabaseClient();
  const { error: delError } = await supabase.from("discovery_windows").delete().not("id", "is", null);
  if (delError) {
    console.error("[admin windows]", delError);
    return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
  }
  if (rows.length) {
    const { error } = await supabase.from("discovery_windows").insert(rows);
    if (error) {
      console.error("[admin windows]", error);
      return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}
