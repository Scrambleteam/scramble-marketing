// Keyword opportunity rules for the Keywords tab. Pure functions with no
// network calls, safe to import from client components. Thresholds are
// starting points; change them here as we learn what is useful.

import { expectedCtr } from "./seo-analysis";

export type Opportunity = "close" | "weak_title" | "further_back" | "page_one" | "not_ranking";

export const OPPORTUNITIES: Record<Opportunity, { label: string; help: string; weight: number }> = {
  close: { label: "Close to page one", help: "Ranking 11 to 20. A better title, description or heading could move it onto page one.", weight: 1 },
  weak_title: { label: "Weak click-through", help: "On page one but few people click. The title or description probably needs work.", weight: 0.8 },
  not_ranking: { label: "Not ranking yet", help: "Suggested search the site doesn't appear for. It may need a page of its own.", weight: 0.7 },
  further_back: { label: "Further back", help: "Ranking 21 or lower. Needs more than a title change.", weight: 0.4 },
  page_one: { label: "Holding on page one", help: "Doing well already. Protect it and don't change it without a reason.", weight: 0.1 },
};

export interface PerformanceRow {
  impressions: number;
  clicks: number;
  position: number;
}

export function classify(perf: PerformanceRow | null): Opportunity {
  if (!perf || perf.impressions === 0) return "not_ranking";
  const ctr = perf.clicks / perf.impressions;
  if (perf.position <= 10) {
    return perf.impressions >= 50 && ctr < expectedCtr(perf.position) * 0.5 ? "weak_title" : "page_one";
  }
  return perf.position <= 20 ? "close" : "further_back";
}

/** Higher is more worth doing. Uses the search volume when we have it, otherwise impressions. */
export function opportunityScore(opportunity: Opportunity, volume: number | null, impressions: number): number {
  const size = volume ?? impressions;
  return Math.round(size * OPPORTUNITIES[opportunity].weight);
}

export interface KeywordRow {
  keyword: string;
  id: string | null;
  source: "search_console" | "suggested" | "manual";
  status: "undecided" | "candidate" | "approved" | "rejected";
  targetPage: string | null;
  reason: string | null;
  volume: number | null;
  volumeKnown: boolean;
  competition: string | null;
  lowBidGbp: number | null;
  highBidGbp: number | null;
  impressions: number | null;
  clicks: number | null;
  position: number | null;
  page: string | null;
  opportunity: Opportunity;
  score: number;
}
