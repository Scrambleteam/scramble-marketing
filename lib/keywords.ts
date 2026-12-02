/**
 * Server-only: builds the Keywords tab for one client.
 *
 * Search Console numbers and Keyword Planner volumes are combined here, in our
 * own code. They are never sent to the AI: the agent only ever sees the
 * keywords the team has approved (and their volumes).
 */

import { createAdminSupabaseClient } from "./supabase";
import { keywordVolumes, searchConsoleQueryPageRows, type KeywordVolume } from "./google-agency";
import { KeywordRow, classify, opportunityScore } from "./keyword-opportunities";

export interface StoredKeyword {
  id: string;
  keyword: string;
  source: "search_console" | "suggested" | "manual";
  status: "candidate" | "approved" | "rejected";
  target_page: string | null;
  reason: string | null;
}

export const normaliseKeyword = (k: string) => k.trim().toLowerCase().replace(/\s+/g, " ");

const SC_LIMIT = 150;

export async function buildKeywordRows(clientId: string): Promise<{
  rows: KeywordRow[];
  searchConsole: "ok" | "not_connected" | "error";
  volumeError: string | null;
  periodLabel: string | null;
}> {
  const supabase = createAdminSupabaseClient();
  const [{ data: client }, { data: storedRaw }] = await Promise.all([
    supabase.from("scramble_users").select("site_url, google_connected").eq("id", clientId).single(),
    supabase
      .from("client_keywords")
      .select("id, keyword, source, status, target_page, reason")
      .eq("scramble_user_id", clientId)
      .limit(1000),
  ]);
  const stored = new Map((storedRaw ?? []).map((r) => [normaliseKeyword(r.keyword), r as StoredKeyword]));

  // Search Console, grouped by search: one row per query with its best page
  type Agg = { impressions: number; clicks: number; posWeighted: number; pages: Map<string, number> };
  const agg = new Map<string, Agg>();
  let searchConsole: "ok" | "not_connected" | "error" = "not_connected";
  let periodLabel: string | null = null;
  if (client?.site_url && client.google_connected) {
    try {
      const { period, rows } = await searchConsoleQueryPageRows(client.site_url);
      periodLabel = `${period.start} to ${period.end}`;
      for (const r of rows) {
        const key = normaliseKeyword(r.query);
        const a = agg.get(key) ?? { impressions: 0, clicks: 0, posWeighted: 0, pages: new Map() };
        a.impressions += r.impressions;
        a.clicks += r.clicks;
        a.posWeighted += r.position * r.impressions;
        a.pages.set(r.page, (a.pages.get(r.page) ?? 0) + r.impressions);
        agg.set(key, a);
      }
      searchConsole = "ok";
    } catch (err) {
      console.error("[keywords search console]", err);
      searchConsole = "error";
    }
  }

  const fromSearchConsole = Array.from(agg.entries())
    .sort((a, b) => b[1].impressions - a[1].impressions)
    .slice(0, SC_LIMIT)
    .map(([k]) => k);
  const allKeywords = Array.from(new Set([...fromSearchConsole, ...stored.keys()]));

  let volumes = new Map<string, KeywordVolume>();
  let volumeError: string | null = null;
  try {
    volumes = (await keywordVolumes(allKeywords)).volumes;
  } catch (err) {
    console.error("[keywords volumes]", err);
    volumeError = err instanceof Error ? err.message : "Couldn't get search volumes";
  }

  const rows: KeywordRow[] = allKeywords.map((k) => {
    const a = agg.get(k);
    const perf = a && a.impressions > 0 ? { impressions: a.impressions, clicks: a.clicks, position: a.posWeighted / a.impressions } : null;
    const s = stored.get(k);
    const v = volumes.get(k);
    const opportunity = classify(perf);
    const volume = v?.monthlySearches ?? null;
    const topPage = a ? Array.from(a.pages.entries()).sort((x, y) => y[1] - x[1])[0]?.[0] ?? null : null;
    return {
      keyword: k,
      id: s?.id ?? null,
      source: s?.source ?? "search_console",
      status: s?.status ?? "undecided",
      targetPage: s?.target_page ?? null,
      reason: s?.reason ?? null,
      volume,
      volumeKnown: !!v,
      competition: v?.competition ?? null,
      lowBidGbp: v?.lowBidGbp ?? null,
      highBidGbp: v?.highBidGbp ?? null,
      impressions: perf ? perf.impressions : null,
      clicks: perf ? perf.clicks : null,
      position: perf ? Math.round(perf.position * 10) / 10 : null,
      page: topPage,
      opportunity,
      score: opportunityScore(opportunity, volume, perf?.impressions ?? 0),
    };
  });
  rows.sort((a, b) => b.score - a.score);
  return { rows, searchConsole, volumeError, periodLabel };
}

/** The approved keywords for a client with their volumes. The only keyword data the agent is ever given. */
export async function approvedKeywordsForAgent(clientId: string): Promise<{ keyword: string; targetPage: string | null; monthlySearches: number | null }[]> {
  const { data } = await createAdminSupabaseClient()
    .from("client_keywords")
    .select("keyword, target_page")
    .eq("scramble_user_id", clientId)
    .eq("status", "approved");
  const list = data ?? [];
  let volumes = new Map<string, KeywordVolume>();
  try {
    volumes = (await keywordVolumes(list.map((r) => r.keyword))).volumes;
  } catch {
    // Volumes are a bonus
  }
  return list.map((r) => ({ keyword: r.keyword, targetPage: r.target_page, monthlySearches: volumes.get(normaliseKeyword(r.keyword))?.monthlySearches ?? null }));
}
