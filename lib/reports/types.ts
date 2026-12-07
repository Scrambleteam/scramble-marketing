// Monthly client reports: shared shapes and helpers. Client-safe (no server imports).

export interface ReportMeasure {
  key: string;
  label: string;
  /** This month */
  value: number;
  /** The month before */
  previous: number | null;
  /** Where we started (the client's first 28 days measured), if we have it */
  baseline: number | null;
  format: "number" | "currency" | "position" | "multiplier" | "percent";
  currency?: string;
  /** Average position: lower is better */
  lowerIsBetter?: boolean;
  /** Spend: more isn't automatically better or worse */
  neutral?: boolean;
  group: "search" | "website" | "ads";
}

export interface ReportQuery {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
  /** Position the month before, or null if it wasn't showing then */
  previousPosition: number | null;
}

export const SOCIAL_PLATFORMS = {
  tiktok: { name: "TikTok", followers: "followers", views: "video views" },
  youtube: { name: "YouTube", followers: "subscribers", views: "views" },
  instagram: { name: "Instagram", followers: "followers", views: "views" },
  facebook: { name: "Facebook", followers: "followers", views: "views" },
} as const;
export type SocialPlatform = keyof typeof SOCIAL_PLATFORMS;

/** Social numbers the team enters at month end (no automatic feed yet) */
export interface SocialStat {
  platform: SocialPlatform;
  /** At the end of the month */
  followers: number | null;
  /** Total views during the month */
  views: number | null;
  /** The page was set up this month, so it started from 0 */
  startedThisMonth: boolean;
  /** From last month's report, when there is one */
  previousFollowers: number | null;
  previousViews: number | null;
  /** Month-end numbers from earlier reports, oldest first (for the growth chart) */
  history?: { month: string; followers: number | null; views: number | null }[];
}

/** A growth chart: one number per week (or per month for social) */
export interface ReportTrend {
  key: string;
  label: string;
  /** Each point covers start..end (inclusive) */
  points: { start: string; end: string; value: number }[];
  /** The day our work began, marked on the chart if it falls inside it */
  workBegan?: string | null;
}

/** The numbers in a report. Safe to show the client once published. */
export interface ReportData {
  month: string;
  period: { start: string; end: string };
  previousPeriod: { start: string; end: string };
  baselineFrom: string | null;
  measures: ReportMeasure[];
  topQueries: ReportQuery[];
  newPageOne: ReportQuery[];
  /** Entered by the team in the report editor */
  social?: SocialStat[];
  /** Weekly growth charts (Google clicks, times seen, website visits) */
  trends?: ReportTrend[];
  /** Sources we couldn't read this time (shown to the team only) */
  skipped?: string[];
}

/** The words in a report. Drafted by the agent, edited and approved by the team. */
export interface ReportContent {
  headline: string;
  summary: string;
  highlights: string[];
  workCompleted: string[];
  nextSteps: string[];
  /** Optional note from the team, e.g. about tracking being set up */
  note?: string;
}

export interface ReportListItem {
  id: string;
  month: string;
  status: "draft" | "published";
  generated_at: string;
  generated_by: string | null;
  updated_at: string;
  updated_by: string | null;
  published_at: string | null;
  published_by: string | null;
}

/** What a client receives for one published report */
export interface PublicReport {
  id: string;
  month: string;
  published_at: string;
  data: ReportData;
  content: ReportContent;
}

export const emptyContent = (): ReportContent => ({ headline: "", summary: "", highlights: [], workCompleted: [], nextSteps: [], note: "" });

/** "2026-11" → "November 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The calendar month, and the month before it, as ISO dates */
export function monthPeriods(month: string) {
  const [y, m] = month.split("-").map(Number);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0));
  const prevStart = new Date(Date.UTC(y, m - 2, 1));
  const prevEnd = new Date(Date.UTC(y, m - 1, 0));
  return { current: { start: iso(start), end: iso(end) }, previous: { start: iso(prevStart), end: iso(prevEnd) } };
}

/** The last complete month, e.g. "2026-11" during December 2026 */
export function lastCompleteMonth(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function formatMeasure(value: number | null, m: Pick<ReportMeasure, "format" | "currency">): string {
  if (value === null || Number.isNaN(value)) return "–";
  switch (m.format) {
    case "currency":
      return new Intl.NumberFormat("en-GB", { style: "currency", currency: m.currency || "GBP", maximumFractionDigits: 0 }).format(value);
    case "position":
      return value > 0 ? value.toFixed(1) : "–";
    case "multiplier":
      return `${value.toFixed(1)}x`;
    case "percent":
      return `${(value * 100).toFixed(1)}%`;
    default:
      return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(value);
  }
}

/** Change from the month before, as shown under each number */
export function changeOf(m: ReportMeasure): { text: string; tone: "good" | "bad" | "flat" } | null {
  if (m.previous === null) return null;
  const diff = m.value - m.previous;
  if (Math.abs(diff) < (m.format === "position" ? 0.05 : 0.5)) return { text: "Same as last month", tone: "flat" };
  let text: string;
  if (m.format === "position") text = `${Math.abs(diff).toFixed(1)} places ${diff < 0 ? "higher" : "lower"}`;
  else if (m.previous > 0) text = `${diff > 0 ? "+" : "−"}${Math.round(Math.abs(diff / m.previous) * 100)}% on last month`;
  else text = `${diff > 0 ? "Up" : "Down"} from ${formatMeasure(m.previous, m)} last month`;
  if (m.neutral) return { text, tone: "flat" };
  const better = m.lowerIsBetter ? diff < 0 : diff > 0;
  return { text, tone: better ? "good" : "bad" };
}

/** Keeps only the known fields of edited content, trimmed and size-limited */
export function cleanContent(raw: unknown): ReportContent | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Nothing to save" };
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const list = (v: unknown, n: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 400)).filter(Boolean).slice(0, n) : [];
  const content: ReportContent = {
    headline: str(r.headline, 140),
    summary: str(r.summary, 1500),
    highlights: list(r.highlights, 8),
    workCompleted: list(r.workCompleted, 15),
    nextSteps: list(r.nextSteps, 10),
    note: str(r.note, 500),
  };
  if (!content.headline || !content.summary) return { error: "The report needs a headline and a summary" };
  return content;
}

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** Keeps only valid social rows from the editor: one per platform */
export function cleanSocial(raw: unknown): SocialStat[] | { error: string } {
  if (!Array.isArray(raw)) return { error: "Social numbers must be a list" };
  const seen = new Set<string>();
  const out: SocialStat[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    if (typeof o.platform !== "string" || !(o.platform in SOCIAL_PLATFORMS) || seen.has(o.platform)) continue;
    seen.add(o.platform);
    const followers = count(o.followers);
    const views = count(o.views);
    if (followers === null && views === null) continue;
    out.push({
      platform: o.platform as SocialPlatform,
      followers,
      views,
      startedThisMonth: o.startedThisMonth === true,
      previousFollowers: count(o.previousFollowers),
      previousViews: count(o.previousViews),
    });
  }
  return out;
}

/** "+120 since last month", "Up from 0: page started this month", or null */
export function socialChange(now: number | null, before: number | null, started: boolean): string | null {
  if (now === null) return null;
  if (started) return "Up from 0: started this month";
  if (before === null) return null;
  const diff = now - before;
  if (diff === 0) return "Same as last month";
  return `${diff > 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("en-GB")} since last month`;
}

/** The newest published report's lists, shown on the client's Overview tab */
export interface LatestReportSummary {
  id: string;
  month: string;
  highlights: string[];
  workCompleted: string[];
  nextSteps: string[];
}

export function toLatest(r: { id: string; month: string; content: unknown }): LatestReportSummary {
  const c = (r.content ?? {}) as Partial<ReportContent>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { id: r.id, month: r.month, highlights: list(c.highlights), workCompleted: list(c.workCompleted), nextSteps: list(c.nextSteps) };
}
