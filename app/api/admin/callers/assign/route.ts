import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { planSplit, previewMoves, type AssignRow, type Move } from "@/lib/prospect-assign";

const UUID_RE = /^[0-9a-f-]{36}$/i;
const MAX = 5000;

/**
 * POST /api/admin/callers/assign
 * Admin only. INTERNAL: cold calling never appears on client portals,
 * client_updates or monthly reports.
 *
 *   { kind: "move",  ids: string[], to: callerId | null, confirm?: { moving } }
 *   { kind: "split", callers: string[],                  confirm?: { moving } }
 *
 * Without `confirm` it only previews: how many move, what's skipped, any
 * callbacks due, and each caller's open count before and after.
 * With `confirm` it applies, through the database function
 * move_caller_prospects, which re-checks every rule in one transaction and
 * records each move in caller_prospect_moves. If the plan has changed since
 * the preview (someone booked or rang in between) it asks to check again.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const kind = body.kind === "split" ? "split" : body.kind === "move" ? "move" : null;
  if (!kind) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const supabase = createAdminSupabaseClient();

  // Callers who can take prospects: anyone not paused (invited counts, so new
  // callers have a list waiting when they first sign in)
  const { data: callerRows, error: callerError } = await supabase.from("callers").select("id, name, status").order("created_at");
  if (callerError) return failed("callers", callerError);
  const usable = (callerRows ?? []).filter((c) => c.status !== "disabled");
  const usableIds = new Set(usable.map((c) => c.id));

  let targets: string[] = [];
  let to: string | null = null;
  let ids: string[] = [];
  if (kind === "move") {
    ids = Array.isArray(body.ids) ? [...new Set<string>(body.ids.filter((x: unknown) => typeof x === "string" && UUID_RE.test(x)))] : [];
    if (!ids.length || ids.length > MAX) return NextResponse.json({ error: "Select at least one prospect" }, { status: 400 });
    if (body.to !== null) {
      if (typeof body.to !== "string" || !usableIds.has(body.to))
        return NextResponse.json({ error: "That caller is paused or no longer exists" }, { status: 400 });
      to = body.to;
    }
  } else {
    targets = Array.isArray(body.callers) ? [...new Set<string>(body.callers.filter((x: unknown) => typeof x === "string"))] : [];
    if (targets.length < 1) return NextResponse.json({ error: "Tick at least one caller" }, { status: 400 });
    if (targets.some((id) => !usableIds.has(id)))
      return NextResponse.json({ error: "One of those callers is paused or no longer exists" }, { status: 400 });
    // Keep the page order so the split is the same every time it's previewed
    targets = usable.map((c) => c.id).filter((id) => targets.includes(id));
  }

  // Everything needed to plan: every prospect (for before/after counts),
  // plus what locks one (a live booking or commission) and what's been rung
  const [prospects, bookings, commissions, logs] = await Promise.all([
    supabase
      .from("caller_prospects")
      .select("id, business_name, assigned_caller_id, status, tier, score, call_count, callback_at, tps_status, ctps_status, scramble_user_id")
      .limit(20000),
    supabase.from("discovery_bookings").select("prospect_id").eq("status", "booked").limit(20000),
    supabase.from("caller_commissions").select("prospect_id").neq("status", "void").limit(20000),
    supabase.from("call_logs").select("prospect_id").limit(100000),
  ]);
  const err = prospects.error || bookings.error || commissions.error || logs.error;
  if (err) return failed("load", err);

  const lockedIds = new Set([...(bookings.data ?? []), ...(commissions.data ?? [])].map((r) => r.prospect_id));
  const calledIds = new Set((logs.data ?? []).map((r) => r.prospect_id));
  const rows: AssignRow[] = (prospects.data ?? []).map((p) => ({
    id: p.id,
    business_name: p.business_name,
    assigned_caller_id: p.assigned_caller_id,
    status: p.status,
    tier: p.tier,
    score: p.score,
    call_count: p.call_count,
    callback_at: p.callback_at,
    tps_status: p.tps_status,
    ctps_status: p.ctps_status,
    locked: p.status === "signed" || p.status === "booked" || !!p.scramble_user_id || lockedIds.has(p.id),
    has_calls: calledIds.has(p.id),
  }));

  const known = new Set(rows.map((r) => r.id));
  const moves: Move[] = kind === "move" ? ids.filter((id) => known.has(id)).map((id) => ({ id, to })) : planSplit(rows, targets);
  const callers = usable.map((c) => ({ id: c.id, name: c.name }));
  const preview = previewMoves(rows, moves, callers, kind);
  // A split leaves out everything not fresh; say how many weren't eligible
  const notEligible = kind === "split" ? rows.filter((r) => !moves.some((m) => m.id === r.id)).length : 0;

  if (!body.confirm) {
    return NextResponse.json({ preview: { ...preview, notFound: kind === "move" ? ids.length - moves.length : 0, notEligible } });
  }

  // Applying. Refuse if the numbers moved since the admin looked.
  if (Number(body.confirm?.moving) !== preview.moving)
    return NextResponse.json(
      { error: "Something changed since you checked (a call or booking came in). Please check the numbers again.", preview: { ...preview, notEligible } },
      { status: 409 }
    );
  if (!preview.moving) return NextResponse.json({ error: "Nothing to move" }, { status: 400 });

  const { data: result, error: rpcError } = await supabase.rpc("move_caller_prospects", {
    p_moves: moves,
    p_actor: admin.email ?? "admin",
    p_kind: kind,
  });
  if (rpcError) {
    if (rpcError.code === "P0001") return NextResponse.json({ error: rpcError.message }, { status: 400 });
    return failed("apply", rpcError);
  }

  // Fresh counts after the move, for the result screen
  const { data: after } = await supabase.from("caller_prospects").select("assigned_caller_id, status, tps_status, ctps_status").limit(20000);
  const open = (after ?? []).filter((r) => ["new", "no_answer", "callback"].includes(r.status) && r.tps_status !== "listed" && r.ctps_status !== "listed");
  const counts = [...callers.map((c) => ({ id: c.id as string | null, name: c.name })), { id: null, name: "Shared (all callers)" }].map((c) => ({
    ...c,
    open: open.filter((r) => r.assigned_caller_id === c.id).length,
  }));

  const r = result as { moved: number; skipped_locked: number; skipped_not_new: number; unchanged: number; not_found: number };
  return NextResponse.json({
    ok: true,
    result: {
      moved: r.moved,
      skippedLocked: r.skipped_locked,
      skippedNotFresh: r.skipped_not_new,
      unchanged: r.unchanged,
      notFound: r.not_found,
      callbacksMoved: preview.callbacks.length,
      counts,
    },
  });
}

function failed(where: string, error: unknown) {
  console.error(`[admin assign ${where}]`, error);
  return NextResponse.json({ error: "Couldn’t move those prospects. Nothing was changed." }, { status: 500 });
}
