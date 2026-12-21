/**
 * Cold-caller rules shared by the server and the caller/admin screens:
 * A/B/C tiers, TPS/CTPS screening (28-day re-check) and the call-prep lead angle.
 * Pure functions only. INTERNAL: never used on client-facing pages.
 */

export type Tier = "A" | "B" | "C";
export type RegisterStatus = "unchecked" | "clear" | "listed";
export type Screening = "clear" | "needs_check" | "expired" | "listed";

export const TPS_RECHECK_DAYS = 28;

export const TIER_LABEL: Record<Tier, string> = { A: "Priority", B: "Good fit", C: "Lower priority" };

/** Higher score_total = bigger marketing gap. A >= 65, B 50-64, C < 50 */
export function tierFromScore(score: number | null | undefined): Tier | null {
  if (score === null || score === undefined || !Number.isFinite(score)) return null;
  return score >= 65 ? "A" : score >= 50 ? "B" : "C";
}

export const TIER_ORDER: Record<string, number> = { A: 0, B: 1, C: 2 };

/**
 * Green only when BOTH registers are clear and the check is under 28 days old.
 * Listed on either = never call. Anything else must be screened before dialling.
 */
export function screeningOf(
  p: { tps_status: RegisterStatus; ctps_status: RegisterStatus; tps_checked_at: string | null },
  now: number
): Screening {
  if (p.tps_status === "listed" || p.ctps_status === "listed") return "listed";
  if (p.tps_status !== "clear" || p.ctps_status !== "clear" || !p.tps_checked_at) return "needs_check";
  return now - Date.parse(p.tps_checked_at) > TPS_RECHECK_DAYS * 86_400_000 ? "expired" : "clear";
}

export const SCREENING_LABEL: Record<Screening, string> = {
  clear: "TPS/CTPS Clear",
  needs_check: "Needs TPS/CTPS check",
  expired: "Re-screen: over 28 days",
  listed: "TPS/CTPS Listed: Do Not Call",
};

export type Angle = "website" | "seo" | "content" | "outreach" | "ads";

export const ANGLES: Record<Angle, { title: string; line: string }> = {
  website: {
    title: "Website rebuild / refresh",
    line: "Visitors on phones or https may struggle or bounce — Herbie and Gabriel can show what a refreshed site could look like on a free 15-minute call.",
  },
  seo: {
    title: "Local SEO",
    line: "Help local customers searching for their trade actually find them — offer to walk through how they show up locally on a free call.",
  },
  content: {
    title: "Content & social",
    line: "Good work and credentials aren't showing online — offer simple, regular content ideas.",
  },
  outreach: {
    title: "Outreach & listings",
    line: "Split or inconsistent directory listings — offer to explain how Scramble tidies up listings and local links.",
  },
  ads: {
    title: "Paid ads",
    line: "Capture people actively searching now (Google/Meta, client controls the ad spend).",
  },
};

// Notes that point to a tired or broken website
const WEBSITE_SIGNS =
  /\bhttp[- ]only\b|\bno https\b|not secure|cert(ificate)?\s*(warning|error|expired|issue|invalid)|ssl\s*(warning|error|expired|issue)|no (mobile|viewport)|not mobile|mobile[- ]unfriendly|not mobile[- ]friendly|\bviewport\b|fixed[- ]width|old copyright|copyright\s*(©\s*)?20(0\d|1\d|2[0-2])\b|©\s*20(0\d|1\d|2[0-2])\b|broken links?|dead links?|slow (load|loading|site|page)|loads? slowly|typos?\b|spelling (mistakes|errors)/i;

/** Suggested lead angle for the call: website signs first, then the highest sub-score */
export function leadAngle(p: {
  score_seo: number | null;
  score_content: number | null;
  score_outreach: number | null;
  score_ads: number | null;
  fit_reason: string | null;
  evidence_notes: string | null;
}): Angle | null {
  if (WEBSITE_SIGNS.test(`${p.fit_reason ?? ""} ${p.evidence_notes ?? ""}`)) return "website";
  const scores: [Angle, number | null][] = [
    ["seo", p.score_seo],
    ["content", p.score_content],
    ["outreach", p.score_outreach],
    ["ads", p.score_ads],
  ];
  let best: [Angle, number] | null = null;
  for (const [angle, s] of scores) if (s !== null && Number.isFinite(s) && (!best || s > best[1])) best = [angle, s];
  return best ? best[0] : null;
}
