/**
 * Moving cold-calling prospects between callers. Pure planning logic, no
 * database access, so it can be tested on its own. INTERNAL ONLY.
 *
 * The database function move_caller_prospects (migration 037) re-checks
 * every rule when the move is confirmed; this file only plans and previews.
 */

export type Tier = "A" | "B" | "C";

export interface AssignRow {
  id: string;
  business_name: string;
  assigned_caller_id: string | null;
  status: string;
  tier: Tier | null;
  score: number | null;
  call_count: number;
  callback_at: string | null;
  tps_status: string;
  ctps_status: string;
  /** signed, booked, linked to a client, or has a live booking or commission */
  locked: boolean;
  /** any call_logs row exists */
  has_calls: boolean;
}

export interface Move {
  id: string;
  to: string | null;
}

export interface CallerRef {
  id: string;
  name: string;
}

/** On a caller's list: the same rule /api/caller/me uses */
export const isOpen = (r: Pick<AssignRow, "status" | "tps_status" | "ctps_status">) =>
  ["new", "no_answer", "callback"].includes(r.status) && r.tps_status !== "listed" && r.ctps_status !== "listed";

/** Untouched: still new and never rung. Only these are shared out by a split. */
export const isFresh = (r: AssignRow) =>
  r.status === "new" && r.call_count === 0 && !r.has_calls && !r.locked && r.tps_status !== "listed" && r.ctps_status !== "listed";

export const hasCallback = (r: Pick<AssignRow, "status" | "callback_at">) => r.status === "callback" && !!r.callback_at;

const TIERS: (Tier | null)[] = ["A", "B", "C", null];

/**
 * Share every fresh prospect evenly between the chosen callers, tier by tier,
 * so each caller gets a fair mix of A, B and C (each tier within one of each
 * other). Best scores are dealt first, so nobody gets all the top ones, and
 * leftovers go to whoever has fewest overall, so totals stay within one too.
 * A prospect already with the caller it's dealt to simply stays put.
 */
export function planSplit(rows: AssignRow[], callerIds: string[]): Move[] {
  const ids = [...new Set(callerIds)];
  if (!ids.length) return [];
  const fresh = rows.filter(isFresh);
  const moves: Move[] = [];
  const totals = new Map(ids.map((id) => [id, 0]));

  for (const tier of TIERS) {
    const group = fresh
      .filter((r) => r.tier === tier)
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.business_name.localeCompare(b.business_name) || a.id.localeCompare(b.id));
    if (!group.length) continue;
    // Each one goes to whoever has the fewest of this tier, then the fewest
    // overall (so leftovers even out across tiers), then snake order so the
    // top scores are spread rather than always landing on the same person
    const inTier = new Map(ids.map((id) => [id, 0]));
    group.forEach((r, i) => {
      const round = Math.floor(i / ids.length);
      const rank = (id: string) => (round % 2 === 0 ? ids.indexOf(id) : ids.length - 1 - ids.indexOf(id));
      const to = [...ids].sort(
        (a, b) => inTier.get(a)! - inTier.get(b)! || totals.get(a)! - totals.get(b)! || rank(a) - rank(b)
      )[0];
      inTier.set(to, inTier.get(to)! + 1);
      totals.set(to, totals.get(to)! + 1);
      moves.push({ id: r.id, to });
    });
  }
  return moves;
}

export interface CallerCount {
  id: string | null; // null = Unassigned
  name: string;
  before: number;
  after: number;
  tiersAfter?: Record<"A" | "B" | "C" | "none", number>;
}

export interface Preview {
  selected: number;
  moving: number;
  unchanged: number;
  skippedLocked: number;
  skippedNotFresh: number;
  callbacks: { id: string; business_name: string; callback_at: string; from: string }[];
  counts: CallerCount[];
}

/**
 * What a set of moves would do: how many really move, what's skipped and
 * how many open prospects each caller has before and after.
 */
export function previewMoves(rows: AssignRow[], moves: Move[], callers: CallerRef[], kind: "move" | "split"): Preview {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const nameOf = (id: string | null) => (id ? callers.find((c) => c.id === id)?.name ?? "Unknown caller" : "Shared (all callers)");
  const after = new Map(rows.map((r) => [r.id, r.assigned_caller_id]));
  let moving = 0;
  let unchanged = 0;
  let skippedLocked = 0;
  let skippedNotFresh = 0;
  const callbacks: Preview["callbacks"] = [];

  for (const m of moves) {
    const r = byId.get(m.id);
    if (!r) continue;
    if (r.locked) skippedLocked++;
    else if (kind === "split" && !isFresh(r)) skippedNotFresh++;
    else if (r.assigned_caller_id === m.to) unchanged++;
    else {
      moving++;
      after.set(r.id, m.to);
      if (hasCallback(r)) callbacks.push({ id: r.id, business_name: r.business_name, callback_at: r.callback_at!, from: nameOf(r.assigned_caller_id) });
    }
  }

  const keys: (string | null)[] = [...callers.map((c) => c.id), null];
  const counts: CallerCount[] = keys.map((id) => {
    const open = rows.filter(isOpen);
    const mine = open.filter((r) => after.get(r.id) === id);
    const tiersAfter = { A: 0, B: 0, C: 0, none: 0 };
    for (const r of mine) tiersAfter[r.tier ?? "none"]++;
    return { id, name: nameOf(id), before: open.filter((r) => r.assigned_caller_id === id).length, after: mine.length, tiersAfter };
  });

  return { selected: moves.length, moving, unchanged, skippedLocked, skippedNotFresh, callbacks, counts };
}
