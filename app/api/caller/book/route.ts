import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { unauthorizedResponse } from "@/lib/api-auth";
import { createDiscoveryEvent } from "@/lib/google-calendar";
import { ATTRIBUTION_DAYS, COMMISSION_PENCE, SLOT_MINUTES, freeSlots, getCallerUser, londonDate, londonTime } from "@/lib/callers";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { screeningOf, type RegisterStatus } from "@/lib/caller-prep";

const UUID_RE = /^[0-9a-f-]{36}$/i;

export const maxDuration = 30;

/**
 * POST /api/caller/book  { prospectId, owner: "Herbie" | "Gabriel", start: ISO }
 * Cold callers only. Books a free discovery call:
 *   1. re-checks the slot is still free (windows, bookings, team calendar)
 *   2. claims it; a unique index on (owner, slot_start) stops two callers
 *      taking the same slot at once
 *   3. adds a timed event to the team calendar and a task in the team app
 *   4. logs "booked" and opens a pending £100 commission for the caller
 */
export async function POST(request: NextRequest) {
  const caller = await getCallerUser(request);
  if (!caller) return unauthorizedResponse("Caller access required");

  const body = await request.json().catch(() => ({}));
  const prospectId = String(body.prospectId ?? "");
  const owner = String(body.owner ?? "");
  const start = Date.parse(String(body.start ?? ""));
  if (!UUID_RE.test(prospectId) || !(TEAM_MEMBERS as readonly string[]).includes(owner) || !Number.isFinite(start))
    return NextResponse.json({ error: "Pick a time" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const { data: p } = await supabase
    .from("caller_prospects")
    .select("id, business_name, contact_name, phone, status, call_count, assigned_caller_id, tps_status, ctps_status, tps_checked_at")
    .eq("id", prospectId)
    .maybeSingle();
  // Shared prospects (no single caller) can be worked by any caller
  if (!p || (p.assigned_caller_id && p.assigned_caller_id !== caller.id))
    return NextResponse.json({ error: "That business isn't on your list" }, { status: 404 });
  if (["dnc", "booked", "signed"].includes(p.status)) return NextResponse.json({ error: "That business has already been dealt with" }, { status: 409 });
  if (screeningOf(p as { tps_status: RegisterStatus; ctps_status: RegisterStatus; tps_checked_at: string | null }, Date.now()) !== "clear")
    return NextResponse.json({ error: "Screen this number on TPS/CTPS before calling" }, { status: 409 });

  // 1. Still free?
  const startIso = new Date(start).toISOString();
  let open;
  try {
    open = await freeSlots({ owner });
  } catch (e) {
    console.error("[caller book] slots", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't check the calendar. Try again in a minute." }, { status: 502 });
  }
  if (!open.some((s) => s.start === startIso)) return NextResponse.json({ error: "Sorry, that slot has just gone. Pick another." }, { status: 409 });

  // 2. Claim it
  const end = new Date(start + SLOT_MINUTES * 60_000);
  const { data: booking, error: bookError } = await supabase
    .from("discovery_bookings")
    .insert({ prospect_id: p.id, caller_id: caller.id, owner, slot_start: startIso, slot_end: end.toISOString() })
    .select("id")
    .single();
  if (bookError || !booking) {
    if (bookError?.code === "23505")
      return NextResponse.json(
        { error: bookError.message.includes("prospect") ? "Someone has just booked this business." : "Sorry, that slot has just gone. Pick another." },
        { status: 409 }
      );
    console.error("[caller book] insert", bookError);
    return NextResponse.json({ error: "Couldn't book that. Try again." }, { status: 500 });
  }

  // 3. Team app task + calendar event (the calendar never blocks the booking)
  const time = londonTime(start);
  const { data: task } = await supabase
    .from("team_tasks")
    .insert({
      title: `Discovery call ${time}: ${p.contact_name ? `${p.contact_name}, ` : ""}${p.business_name}`.slice(0, 200),
      owner,
      due_date: londonDate(start),
      source: "discovery_call",
      source_id: booking.id,
      created_by: `Caller: ${caller.name}`,
    })
    .select("id")
    .single();

  let eventId: string | null = null;
  try {
    eventId = await createDiscoveryEvent({
      bookingId: booking.id,
      owner,
      start: new Date(start),
      end,
      business: p.business_name,
      contact: p.contact_name,
      phone: p.phone,
    });
  } catch (e) {
    console.error("[caller book] calendar", e instanceof Error ? e.message : e);
  }
  await supabase.from("discovery_bookings").update({ gcal_event_id: eventId, task_id: task?.id ?? null }).eq("id", booking.id);

  // 4. Log it and open the commission
  const nowIso = new Date().toISOString();
  await supabase.from("call_logs").insert({ caller_id: caller.id, prospect_id: p.id, outcome: "booked", note: `${owner}, ${londonDate(start)} ${time}` });
  await supabase
    .from("caller_prospects")
    .update({ status: "booked", callback_at: null, last_called_at: nowIso, call_count: (p.call_count ?? 0) + 1, updated_at: nowIso })
    .eq("id", p.id);
  await supabase.from("caller_commissions").upsert(
    {
      caller_id: caller.id,
      prospect_id: p.id,
      booking_id: booking.id,
      amount_pence: COMMISSION_PENCE,
      attribution_ends_at: new Date(start + ATTRIBUTION_DAYS * 86_400_000).toISOString(),
    },
    { onConflict: "prospect_id", ignoreDuplicates: true }
  );

  return NextResponse.json({ ok: true, owner, start: startIso });
}
