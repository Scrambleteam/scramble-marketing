import { NextRequest, NextResponse } from "next/server";
import { unauthorizedResponse } from "@/lib/api-auth";
import { freeSlots, getCallerUser } from "@/lib/callers";

/**
 * GET /api/caller/slots
 * Cold callers only. Open discovery-call slots: start/end times and whose
 * calendar (first name) only. No event titles, attendees or clients.
 */
export async function GET(request: NextRequest) {
  const caller = await getCallerUser(request);
  if (!caller) return unauthorizedResponse("Caller access required");
  try {
    return NextResponse.json({ slots: await freeSlots() });
  } catch (e) {
    console.error("[caller slots]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load the calendar. Try again in a minute." }, { status: 502 });
  }
}
