import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { unauthorizedResponse } from "@/lib/api-auth";
import { getCallerUser } from "@/lib/callers";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const OUTCOMES = ["no_answer", "not_interested", "callback", "dnc"] as const;
type LogOutcome = (typeof OUTCOMES)[number];

/**
 * POST /api/caller/log
 * Cold callers only. Body:
 *   { prospectId, outcome: "no_answer" | "not_interested" | "callback" | "dnc", callbackAt?, note? }
 *   { prospectId, tps: "clear" | "listed" }   (the caller checked the TPS/CTPS register)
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
    .select("id, status, call_count, assigned_caller_id")
    .eq("id", prospectId)
    .maybeSingle();
  if (!p || p.assigned_caller_id !== caller.id) return NextResponse.json({ error: "That business isn't on your list" }, { status: 404 });
  if (["dnc", "booked", "signed"].includes(p.status)) return NextResponse.json({ error: "That business has already been dealt with" }, { status: 409 });

  const nowIso = new Date().toISOString();

  // TPS/CTPS check result
  if (body.tps === "clear" || body.tps === "listed") {
    const listed = body.tps === "listed";
    await supabase
      .from("caller_prospects")
      .update({ tps_status: body.tps, ...(listed ? { status: "dnc", dnc_reason: "On TPS/CTPS" } : {}), updated_at: nowIso })
      .eq("id", p.id);
    if (listed) await supabase.from("call_logs").insert({ caller_id: caller.id, prospect_id: p.id, outcome: "dnc", note: "On TPS/CTPS (checked before calling)" });
    return NextResponse.json({ ok: true });
  }

  const outcome = body.outcome as LogOutcome;
  if (!OUTCOMES.includes(outcome)) return NextResponse.json({ error: "Choose an outcome" }, { status: 400 });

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
