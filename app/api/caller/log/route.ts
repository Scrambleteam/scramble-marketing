import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { unauthorizedResponse } from "@/lib/api-auth";
import { getCallerUser } from "@/lib/callers";
import { screeningOf, type RegisterStatus } from "@/lib/caller-prep";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const OUTCOMES = ["no_answer", "not_interested", "callback", "dnc"] as const;
type LogOutcome = (typeof OUTCOMES)[number];

/**
 * POST /api/caller/log
 * Cold callers only. Body:
 *   { prospectId, outcome: "no_answer" | "not_interested" | "callback" | "dnc", callbackAt?, note? }
 *   { prospectId, tps: "clear" | "listed" }   (the caller screened the number on both TPS and CTPS)
 * Outcomes other than "dnc" need a TPS/CTPS screen that is clear and under 28 days old.
 * "booked" is logged by /api/caller/book. A DNC flag (or a TPS-listed number)
 * suppresses the business for every caller.
 */
export async function POST(request: NextRequest) {
  const caller = await getCallerUser(request);
  if (!caller) return unauthorizedResponse("Caller access required");

  const body = await request.json().catch(() => ({}));
  const prospectId = String(body.prospectId ?? "");
  if (!UUID_RE.test(prospectId)) return NextResponse.json({ error: "Unknown prospect" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const { data: p } = await supabase
    .from("caller_prospects")
    .select("id, status, call_count, assigned_caller_id, tps_status, ctps_status, tps_checked_at")
    .eq("id", prospectId)
    .maybeSingle();
  // Shared prospects (no single caller) can be worked by any caller
  if (!p || (p.assigned_caller_id && p.assigned_caller_id !== caller.id))
    return NextResponse.json({ error: "That business isn't on your list" }, { status: 404 });
  if (["dnc", "booked", "signed"].includes(p.status))
    return NextResponse.json({ error: "That business has already been dealt with (someone may have just updated it)" }, { status: 409 });

  const nowIso = new Date().toISOString();

  // TPS/CTPS screening result (both registers)
  if (body.tps === "clear" || body.tps === "listed") {
    const listed = body.tps === "listed";
    await supabase
      .from("caller_prospects")
      .update(
        listed
          ? { tps_status: "listed", dnc_reason: "On TPS/CTPS (screened by caller)", updated_at: nowIso }
          : { tps_status: "clear", ctps_status: "clear", tps_checked_at: nowIso, updated_at: nowIso }
      )
      .eq("id", p.id);
    if (listed) await supabase.from("call_logs").insert({ caller_id: caller.id, prospect_id: p.id, outcome: "dnc", note: "On TPS/CTPS (checked before calling)" });
    return NextResponse.json({ ok: true });
  }

  const outcome = body.outcome as LogOutcome;
  if (!OUTCOMES.includes(outcome)) return NextResponse.json({ error: "Choose an outcome" }, { status: 400 });
  if (outcome !== "dnc" && screeningOf(p as { tps_status: RegisterStatus; ctps_status: RegisterStatus; tps_checked_at: string | null }, Date.now()) !== "clear")
    return NextResponse.json({ error: "Screen this number on TPS/CTPS before calling" }, { status: 409 });

  let callbackAt: string | null = null;
  if (outcome === "callback") {
    const t = Date.parse(String(body.callbackAt ?? ""));
    if (!Number.isFinite(t) || t < Date.now() - 5 * 60_000) return NextResponse.json({ error: "Pick a callback time in the future" }, { status: 400 });
    callbackAt = new Date(t).toISOString();
  }
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;

  const { error: logError } = await supabase
    .from("call_logs")
    .insert({ caller_id: caller.id, prospect_id: p.id, outcome, callback_at: callbackAt, note });
  if (logError) {
    console.error("[caller log]", logError);
    return NextResponse.json({ error: "Couldn't save that. Try again." }, { status: 500 });
  }

  await supabase
    .from("caller_prospects")
    .update({
      status: outcome,
      callback_at: callbackAt,
      last_called_at: nowIso,
      call_count: (p.call_count ?? 0) + 1,
      ...(outcome === "dnc" ? { dnc_reason: note ?? "Flagged by caller" } : {}),
      updated_at: nowIso,
    })
    .eq("id", p.id);

  return NextResponse.json({ ok: true });
}
