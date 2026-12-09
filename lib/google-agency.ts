/**
 * Server-only helpers for the agency Google connection.
 *
 * Scramble holds ONE Google connection (the agency account clients add as a
 * user on their Search Console, GA4 and Google Ads). Every call here uses
 * that account's token; which client's data is read is decided by the
 * property IDs an admin assigned on scramble_users — never by the client.
 */

import { createAdminSupabaseClient } from "./supabase";
import { DAY_MS, cachedAds } from "./ads-cache";
import type { PageEngagement, QueryRow } from "./seo-analysis";

export const AGENCY_GOOGLE_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/webmasters.readonly", // Search Console (read)
  "https://www.googleapis.com/auth/analytics.readonly", // GA4 Admin + Data (read)
  "https://www.googleapis.com/auth/adwords", // Google Ads (read + manage campaigns)
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly", // list calendars, to pick the team one
  "https://www.googleapis.com/auth/calendar.events", // team tasks -> Scramble calendar
];

/** httpOnly cookie holding the OAuth state between initiate and callback */
export const OAUTH_STATE_COOKIE = "scramble_google_oauth_state";

// Google retires Ads API versions regularly (v22 was blocked with
// UNSUPPORTED_VERSION). As of 2026-11-18 the available versions are v23 to
// v26 and Google recommends v26. Check
// https://developers.google.com/google-ads/api/docs/sunset-dates every few
// months, and override with GOOGLE_ADS_API_VERSION without a code change.
const ADS_API_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v26";

export class AgencyGoogleError extends Error {
  constructor(
    public readonly code: "not_connected" | "reconnect_required" | "not_configured" | "api_error",
    message: string
  ) {
    super(message);
    this.name = "AgencyGoogleError";
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Connection + token
// ─────────────────────────────────────────────────────────────────────────────

export interface AgencyConnection {
  google_account_email: string;
  granted_scopes: string;
  connected_by_email: string | null;
  updated_at: string;
}

export async function getAgencyConnection(): Promise<AgencyConnection | null> {
  const supabase = createAdminSupabaseClient();
  const { data } = await supabase
    .from("agency_google_connection")
    .select("google_account_email, granted_scopes, connected_by_email, updated_at")
    .eq("provider", "google")
    .maybeSingle();
  return data;
}

export async function getAgencyAccessToken(): Promise<string> {
  const supabase = createAdminSupabaseClient();
  const { data: row } = await supabase
    .from("agency_google_connection")
    .select("access_token, refresh_token, token_expires_at")
    .eq("provider", "google")
    .maybeSingle();

  if (!row) throw new AgencyGoogleError("not_connected", "The agency Google account is not connected");

  const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
  if (expiresAt - Date.now() > 60_000) return row.access_token;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      refresh_token: row.refresh_token,
      grant_type: "refresh_token",
    }).toString(),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    console.error("[agency google] token refresh failed", res.status, body?.error);
    if (body?.error === "invalid_grant") {
      throw new AgencyGoogleError(
        "reconnect_required",
        "The agency Google connection has expired or was revoked. Reconnect it from the admin page."
      );
    }
    throw new AgencyGoogleError("api_error", `Google token refresh failed (${res.status})`);
  }

  const token = await res.json();
  await supabase
    .from("agency_google_connection")
    .update({
      access_token: token.access_token,
      token_expires_at: new Date(Date.now() + token.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("provider", "google");

  return token.access_token as string;
}

async function googleJson<T>(url: string, init: RequestInit = {}, extraHeaders: Record<string, string> = {}): Promise<T> {
  const token = await getAgencyAccessToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new AgencyGoogleError("api_error", `Google API ${res.status}: ${describeGoogleError(body, res.statusText)}`);
  }
  return res.json() as Promise<T>;
}

/**
 * Turns a Google error body into a readable message. The Google Ads API hides
 * the real reason (for example INVALID_LOGIN_CUSTOMER_ID) inside
 * error.details[].errors[], so include those instead of only the generic
 * "Request contains an invalid argument". Never includes tokens or headers.
 */
export function describeGoogleError(body: unknown, fallback: string): string {
  const err = (body as { error?: { message?: string; status?: string; details?: unknown[] } } | null)?.error;
  const topLevel = (body as { message?: string } | null)?.message;
  const parts: string[] = [err?.message || topLevel || fallback];
  const detailErrors: string[] = [];
  for (const d of err?.details ?? []) {
    const errors = (d as { errors?: { errorCode?: Record<string, string>; message?: string }[] }).errors;
    for (const e of errors ?? []) {
      const code = e.errorCode ? Object.values(e.errorCode)[0] : "";
      detailErrors.push([code, e.message].filter(Boolean).join(": "));
    }
  }
  if (detailErrors.length) parts.push(`(${detailErrors.slice(0, 3).join("; ")})`);
  return parts.join(" ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Listing what the agency account can see (admin property picker)
// ─────────────────────────────────────────────────────────────────────────────

export interface PropertyOption {
  id: string;
  label: string;
}

export async function listSearchConsoleSites(): Promise<PropertyOption[]> {
  const data = await googleJson<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(
    "https://www.googleapis.com/webmasters/v3/sites"
  );
  return (data.siteEntry || [])
    .filter((s) => s.permissionLevel !== "siteUnverifiedUser")
    .map((s) => ({ id: s.siteUrl, label: s.siteUrl }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function listAnalyticsProperties(): Promise<PropertyOption[]> {
  const options: PropertyOption[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL("https://analyticsadmin.googleapis.com/v1beta/accountSummaries");
    url.searchParams.set("pageSize", "200");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const data = await googleJson<{
      accountSummaries?: { displayName: string; propertySummaries?: { property: string; displayName: string }[] }[];
      nextPageToken?: string;
    }>(url.toString());
    for (const account of data.accountSummaries || []) {
      for (const p of account.propertySummaries || []) {
        options.push({
          id: p.property.replace(/^properties\//, ""),
          label: `${p.displayName} (${account.displayName})`,
        });
      }
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

function adsHeaders(): Record<string, string> {
  // Google's Cloud console now grants Ads API access per project, so a developer
  // token is optional. It is sent only when one is set.
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const headers: Record<string, string> = developerToken ? { "developer-token": developerToken } : {};
  const loginCustomerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, "");
  if (loginCustomerId) headers["login-customer-id"] = loginCustomerId;
  return headers;
}

// Google Ads is called directly (our own Cloud project and the agency Google
// sign-in). Search Console and Analytics are called directly too.
async function adsJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  return googleJson<T>(`https://googleads.googleapis.com/${ADS_API_VERSION}${path}`, init, adsHeaders());
}

export interface DirectAdsTest {
  ok: boolean;
  /** Human-readable result; never includes tokens */
  message: string;
  accessibleAccounts?: number;
  clientAccounts?: number;
}

/**
 * Checks the Google Ads API can be reached: lists the accounts the agency
 * Google sign-in can see and the accounts under the manager account. Read-only.
 */
export async function testDirectAds(): Promise<DirectAdsTest> {
  try {
    const headers = adsHeaders();
    const base = `https://googleads.googleapis.com/${ADS_API_VERSION}`;
    const accessible = await googleJson<{ resourceNames?: string[] }>(`${base}/customers:listAccessibleCustomers`, { method: "GET" }, headers);
    const accessibleAccounts = accessible.resourceNames?.length ?? 0;

    const managerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, "");
    if (!managerId) {
      return { ok: true, accessibleAccounts, message: `Direct access works. The agency sign-in can see ${accessibleAccounts} Google Ads account(s). No manager account is set (GOOGLE_ADS_LOGIN_CUSTOMER_ID).` };
    }
    const rows = await googleJson<{ results?: unknown[] }>(
      `${base}/customers/${managerId}/googleAds:search`,
      {
        method: "POST",
        body: JSON.stringify({
          query: "SELECT customer_client.id, customer_client.manager FROM customer_client WHERE customer_client.level <= 1",
        }),
      },
      headers
    );
    const clientAccounts = rows.results?.length ?? 0;
    return {
      ok: true,
      accessibleAccounts,
      clientAccounts,
      message: `Direct access works. The agency sign-in can see ${accessibleAccounts} account(s), and the manager account ${formatAdsId(managerId)} lists ${clientAccounts} account(s) under it.`,
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Direct Google Ads call failed" };
  }
}

export interface KeywordVolume {
  keyword: string;
  /** Average monthly searches in the UK; null when Google gives no figure */
  monthlySearches: number | null;
  competition: string | null;
  lowBidGbp: number | null;
  highBidGbp: number | null;
}

export interface KeywordTest {
  ok: boolean;
  message: string;
  accountUsed?: string;
  results?: KeywordVolume[];
}

const KEYWORD_VOLUME_MS = 7 * DAY_MS;
const kwCacheKey = (k: string) => `kw-volume:uk:${k}`;

/** Which Ads account Keyword Planner is asked through: the override, then the manager account, then the first client account */
async function keywordAccounts(): Promise<string[]> {
  const clean = (v?: string) => v?.replace(/-/g, "") || "";
  const override = clean(process.env.GOOGLE_ADS_KEYWORD_CUSTOMER_ID);
  if (override) return [override];
  const ids: string[] = [];
  const manager = clean(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  if (manager) ids.push(manager);
  try {
    const first = (await listAdsAccounts())[0]?.id;
    if (first && !ids.includes(clean(first))) ids.push(clean(first));
  } catch {
    // The manager account alone may still work
  }
  return ids;
}

type PlannerResult = {
  text: string;
  keywordMetrics?: {
    avgMonthlySearches?: string | number;
    competition?: string;
    lowTopOfPageBidMicros?: string | number;
    highTopOfPageBidMicros?: string | number;
  };
};

async function fetchKeywordVolumes(keywords: string[]): Promise<{ account: string; volumes: KeywordVolume[] }> {
  const accounts = await keywordAccounts();
  if (accounts.length === 0) throw new AgencyGoogleError("api_error", "No Google Ads account was found to ask Keyword Planner with.");
  let lastError: unknown;
  for (const account of accounts) {
    try {
      const data = await adsJson<{ results?: PlannerResult[] }>(`/customers/${account}:generateKeywordHistoricalMetrics`, {
        method: "POST",
        body: JSON.stringify({
          keywords,
          geoTargetConstants: ["geoTargetConstants/2826"], // United Kingdom
          language: "languageConstants/1000", // English
          keywordPlanNetwork: "GOOGLE_SEARCH",
        }),
      });
      const num = (v: string | number | undefined) => (v === undefined || v === null ? null : Number(v));
      const bid = (v: string | number | undefined) => (num(v) === null ? null : Math.round((num(v) as number) / 10000) / 100);
      const volumes = (data.results ?? []).map<KeywordVolume>((r) => ({
        keyword: r.text.toLowerCase(),
        monthlySearches: num(r.keywordMetrics?.avgMonthlySearches),
        competition: r.keywordMetrics?.competition ?? null,
        lowBidGbp: bid(r.keywordMetrics?.lowTopOfPageBidMicros),
        highBidGbp: bid(r.keywordMetrics?.highTopOfPageBidMicros),
      }));
      return { account, volumes };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Keyword Planner call failed");
}

/**
 * UK monthly search volumes from Google Keyword Planner. Each search is cached
 * for a week on its own, so only searches we haven't looked up recently go to
 * Google. Read-only. Returns a map keyed by the lower-cased search.
 */
export async function keywordVolumes(keywords: string[]): Promise<{ volumes: Map<string, KeywordVolume>; accountUsed?: string }> {
  const wanted = Array.from(new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean)));
  const volumes = new Map<string, KeywordVolume>();
  if (wanted.length === 0) return { volumes };

  const supabase = createAdminSupabaseClient();
  const cached = new Map<string, { data: KeywordVolume; at: number }>();
  try {
    for (let i = 0; i < wanted.length; i += 200) {
      const { data } = await supabase
        .from("ads_cache")
        .select("cache_key, data, fetched_at")
        .in("cache_key", wanted.slice(i, i + 200).map(kwCacheKey));
      for (const row of data ?? []) cached.set(String(row.cache_key), { data: row.data as KeywordVolume, at: new Date(row.fetched_at).getTime() });
    }
  } catch {
    // Cache unavailable: ask Google for everything
  }

  const missing: string[] = [];
  for (const k of wanted) {
    const hit = cached.get(kwCacheKey(k));
    if (hit && Date.now() - hit.at < KEYWORD_VOLUME_MS) volumes.set(k, hit.data);
    else missing.push(k);
  }
  if (missing.length === 0) return { volumes };

  let accountUsed: string | undefined;
  try {
    for (let i = 0; i < missing.length; i += 500) {
      const batch = missing.slice(i, i + 500);
      const fetched = await fetchKeywordVolumes(batch);
      accountUsed = fetched.account;
      const byText = new Map(fetched.volumes.map((v) => [v.keyword, v]));
      const rows = batch.map((k) => {
        const v = byText.get(k) ?? { keyword: k, monthlySearches: null, competition: null, lowBidGbp: null, highBidGbp: null };
        volumes.set(k, v);
        return { cache_key: kwCacheKey(k), data: v as unknown as object, fetched_at: new Date().toISOString() };
      });
      try {
        await supabase.from("ads_cache").upsert(rows);
      } catch {
        // Not being able to save is not worth failing the request
      }
    }
  } catch (err) {
    // Fall back to older copies where we have them, otherwise report the failure
    for (const k of missing) {
      const old = cached.get(kwCacheKey(k));
      if (old) volumes.set(k, old.data);
    }
    if (missing.some((k) => !volumes.has(k))) throw err;
  }
  return { volumes, accountUsed: accountUsed ? formatAdsId(accountUsed) : undefined };
}

/** Feasibility test used by the "Test keyword data" button in the agency Google panel */
export async function testKeywordVolumes(keywords: string[]): Promise<KeywordTest> {
  const cleaned = Array.from(new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))).slice(0, 20);
  if (cleaned.length === 0) return { ok: false, message: "Add at least one search to test." };
  try {
    const { volumes, accountUsed } = await keywordVolumes(cleaned);
    const results = cleaned.map((k) => volumes.get(k)).filter((v): v is KeywordVolume => !!v);
    return { ok: true, accountUsed, results, message: `Keyword Planner answered for ${results.length} search(es), UK only.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Keyword Planner call failed" };
  }
}

async function adsSearch<T>(customerId: string, query: string): Promise<T[]> {
  const data = await adsJson<{ results?: T[] }>(`/customers/${customerId}/googleAds:search`, {
    method: "POST",
    body: JSON.stringify({ query }),
  });
  return data.results || [];
}

/** Account list is kept for an hour so the hub and workspaces don't each call Google */
export function listAdsAccounts(): Promise<PropertyOption[]> {
  return cachedAds("ads-accounts", 60 * 60 * 1000, fetchAdsAccounts);
}

async function fetchAdsAccounts(): Promise<PropertyOption[]> {
  const managerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, "");

  // With a manager (MCC) account: list the client accounts linked under it.
  if (managerId) {
    const rows = await adsSearch<{
      customerClient: { id: string; descriptiveName?: string; manager: boolean };
    }>(
      managerId,
      "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager FROM customer_client WHERE customer_client.level <= 1"
    );
    return rows
      .filter((r) => !r.customerClient.manager)
      .map((r) => ({
        id: String(r.customerClient.id),
        label: `${r.customerClient.descriptiveName || "Unnamed account"} (${formatAdsId(String(r.customerClient.id))})`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  // Without one: every account the agency user has been added to directly.
  const data = await adsJson<{ resourceNames?: string[] }>("/customers:listAccessibleCustomers");
  return (data.resourceNames || []).map((name) => {
    const id = name.replace(/^customers\//, "");
    return { id, label: formatAdsId(id) };
  });
}

function formatAdsId(id: string) {
  return id.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
}

// ─────────────────────────────────────────────────────────────────────────────
// Metrics for the client dashboard (last 28 days vs the 28 days before)
// ─────────────────────────────────────────────────────────────────────────────

export interface Metric {
  label: string;
  current: number;
  previous: number;
  format: "number" | "currency" | "duration" | "position" | "multiplier";
  currency?: string;
  /** For metrics like average position, where going down is good */
  lowerIsBetter?: boolean;
}

export interface Period {
  start: string;
  end: string;
}

function periods(lagDays: number): { current: Period; previous: Period } {
  const day = 24 * 60 * 60 * 1000;
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const end = new Date(Date.now() - lagDays * day);
  const start = new Date(end.getTime() - 27 * day);
  const prevEnd = new Date(start.getTime() - day);
  const prevStart = new Date(prevEnd.getTime() - 27 * day);
  return {
    current: { start: fmt(start), end: fmt(end) },
    previous: { start: fmt(prevStart), end: fmt(prevEnd) },
  };
}

export async function searchConsoleMetrics(siteUrl: string): Promise<{ period: Period; metrics: Metric[] }> {
  // Search Console data is usually 2–3 days behind
  const { current, previous } = periods(3);
  const query = (p: Period) =>
    googleJson<{ rows?: { clicks: number; impressions: number; position: number }[] }>(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      { method: "POST", body: JSON.stringify({ startDate: p.start, endDate: p.end }) }
    ).then((d) => d.rows?.[0] ?? { clicks: 0, impressions: 0, position: 0 });

  const [cur, prev] = await Promise.all([query(current), query(previous)]);
  return {
    period: current,
    metrics: [
      { label: "Impressions", current: cur.impressions, previous: prev.impressions, format: "number" },
      { label: "Clicks", current: cur.clicks, previous: prev.clicks, format: "number" },
      { label: "Avg position", current: cur.position, previous: prev.position, format: "position", lowerIsBetter: true },
    ],
  };
}

export async function analyticsMetrics(propertyId: string): Promise<{ period: Period; metrics: Metric[] }> {
  const { current, previous } = periods(1);
  const data = await googleJson<{
    rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[];
  }>(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: "POST",
    body: JSON.stringify({
      dateRanges: [
        { startDate: current.start, endDate: current.end, name: "current" },
        { startDate: previous.start, endDate: previous.end, name: "previous" },
      ],
      metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "averageSessionDuration" }],
    }),
  });

  // With two date ranges GA4 adds a dateRange dimension to each row
  const byRange = (name: string) =>
    data.rows?.find((r) => r.dimensionValues?.[0]?.value === name)?.metricValues.map((m) => Number(m.value)) ?? [0, 0, 0];
  const cur = byRange("current");
  const prev = byRange("previous");

  return {
    period: current,
    metrics: [
      { label: "Users", current: cur[0], previous: prev[0], format: "number" },
      { label: "Sessions", current: cur[1], previous: prev[1], format: "number" },
      { label: "Avg session", current: cur[2], previous: prev[2], format: "duration" },
    ],
  };
}

/** Organic search enquiries: GA4 key events from the "Organic Search" channel, last 28 days vs the 28 before. Refreshed every 6 hours. */
export async function analyticsEnquiries(propertyId: string): Promise<{ period: Period; current: number; previous: number }> {
  if (!/^\d+$/.test(propertyId)) throw new AgencyGoogleError("api_error", "Invalid GA4 property ID");
  const { current, previous } = periods(1);
  return cachedAds(`ga-enquiries:${propertyId}`, 6 * 60 * 60 * 1000, async () => {
    const data = await googleJson<{
      rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[];
    }>(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: "POST",
      body: JSON.stringify({
        dateRanges: [
          { startDate: current.start, endDate: current.end, name: "current" },
          { startDate: previous.start, endDate: previous.end, name: "previous" },
        ],
        metrics: [{ name: "keyEvents" }],
        dimensionFilter: {
          filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: "Organic Search" } },
        },
      }),
    });
    const byRange = (name: string) =>
      Number(data.rows?.find((r) => r.dimensionValues?.[0]?.value === name)?.metricValues?.[0]?.value ?? 0);
    return { period: current, current: byRange("current"), previous: byRange("previous") };
  });
}

/** Number of search queries the site ranks for on page one (average position 10 or better), last 28 days vs the 28 before. Refreshed every 6 hours. */
export async function searchConsolePageOneKeywords(siteUrl: string): Promise<{ period: Period; current: number; previous: number }> {
  const { current, previous } = periods(3);
  return cachedAds(`sc-pageone:${siteUrl}`, 6 * 60 * 60 * 1000, async () => {
    const [cur, prev] = await Promise.all([searchConsoleQueryRows(siteUrl, current), searchConsoleQueryRows(siteUrl, previous)]);
    const count = (rows: QueryRow[]) => rows.filter((r) => r.position <= 10).length;
    return { period: current, current: count(cur), previous: count(prev) };
  });
}

/** Ads metrics are refreshed once a day per account (see lib/ads-cache.ts) */
export async function adsMetrics(customerId: string): Promise<{ period: Period; metrics: Metric[] }> {
  const id = customerId.replace(/-/g, "");
  if (!/^\d{10}$/.test(id)) throw new AgencyGoogleError("api_error", "Invalid Google Ads customer ID");
  return cachedAds(`ads-metrics:${id}`, DAY_MS, () => fetchAdsMetrics(id));
}

async function fetchAdsMetrics(id: string): Promise<{ period: Period; metrics: Metric[] }> {
  const { current, previous } = periods(1);
  type Row = {
    customer?: { currencyCode?: string };
    metrics?: { costMicros?: string; conversions?: number; conversionsValue?: number };
  };
  const query = (p: Period) =>
    adsSearch<Row>(
      id,
      `SELECT customer.currency_code, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${p.start}' AND '${p.end}'`
    ).then((rows) => {
      const r = rows[0];
      const cost = Number(r?.metrics?.costMicros ?? 0) / 1_000_000;
      const conversions = Number(r?.metrics?.conversions ?? 0);
      const value = Number(r?.metrics?.conversionsValue ?? 0);
      return { cost, conversions, roas: cost > 0 ? value / cost : 0, currency: r?.customer?.currencyCode };
    });

  const [cur, prev] = await Promise.all([query(current), query(previous)]);
  const currency = cur.currency || prev.currency || "GBP";
  return {
    period: current,
    metrics: [
      { label: "Spend", current: cur.cost, previous: prev.cost, format: "currency", currency },
      { label: "Conversions", current: cur.conversions, previous: prev.conversions, format: "number" },
      { label: "ROAS", current: cur.roas, previous: prev.roas, format: "multiplier" },
    ],
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Raw rows for the SEO worker (read-only)
// ─────────────────────────────────────────────────────────────────────────────

/** The last 28 days and the 28 days before, ending `lagDays` ago */
export function reportingPeriods(lagDays: number) {
  return periods(lagDays);
}

export interface QueryPageRow {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  position: number;
}

/** Search Console performance by query and page for one period (up to 5,000 rows). Refreshed every 6 hours. */
export async function searchConsoleQueryPageRows(siteUrl: string): Promise<{ period: Period; rows: QueryPageRow[] }> {
  const { current } = periods(3);
  return cachedAds(`sc-query-page:${siteUrl}`, 6 * 60 * 60 * 1000, async () => {
    const data = await googleJson<{
      rows?: { keys: string[]; clicks: number; impressions: number; position: number }[];
    }>(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      body: JSON.stringify({ startDate: current.start, endDate: current.end, dimensions: ["query", "page"], rowLimit: 5000 }),
    });
    return {
      period: current,
      rows: (data.rows || []).map((r) => ({ query: r.keys[0], page: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position })),
    };
  });
}

/** Search Console performance by query for one period (top 1,000 by clicks) */
export async function searchConsoleQueryRows(siteUrl: string, period: Period): Promise<QueryRow[]> {
  const data = await googleJson<{
    rows?: { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[];
  }>(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    body: JSON.stringify({ startDate: period.start, endDate: period.end, dimensions: ["query"], rowLimit: 1000 }),
  });
  return (data.rows || []).map((r) => ({
    query: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
  }));
}

/** GA4 engagement by landing page for one period (top 100 by sessions) */
export async function analyticsLandingPages(propertyId: string, period: Period): Promise<PageEngagement[]> {
  if (!/^\d+$/.test(propertyId)) throw new AgencyGoogleError("api_error", "Invalid GA4 property ID");
  const data = await googleJson<{
    rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[];
  }>(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: "POST",
    body: JSON.stringify({
      dateRanges: [{ startDate: period.start, endDate: period.end }],
      dimensions: [{ name: "landingPage" }],
      metrics: [{ name: "sessions" }, { name: "engagementRate" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 100,
    }),
  });
  return (data.rows || []).map((r) => ({
    page: r.dimensionValues[0].value,
    sessions: Number(r.metricValues[0].value),
    engagementRate: Number(r.metricValues[1].value),
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Totals for any date range (monthly reports)
// ─────────────────────────────────────────────────────────────────────────────

export interface SearchTotals {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/** Search Console totals for one date range */
export async function searchConsoleTotals(siteUrl: string, period: Period): Promise<SearchTotals> {
  const d = await googleJson<{ rows?: { clicks: number; impressions: number; ctr: number; position: number }[] }>(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    { method: "POST", body: JSON.stringify({ startDate: period.start, endDate: period.end }) }
  );
  const r = d.rows?.[0];
  return { clicks: r?.clicks ?? 0, impressions: r?.impressions ?? 0, ctr: r?.ctr ?? 0, position: r?.position ?? 0 };
}

export interface WebsiteTotals {
  users: number;
  sessions: number;
  /** GA4 key events from every channel */
  keyEvents: number;
  /** GA4 key events from organic search only (the dashboard's "Enquiries") */
  organicEnquiries: number;
}

/** GA4 totals for two date ranges at once */
export async function analyticsTotals(propertyId: string, current: Period, previous: Period): Promise<{ current: WebsiteTotals; previous: WebsiteTotals }> {
  if (!/^\d+$/.test(propertyId)) throw new AgencyGoogleError("api_error", "Invalid GA4 property ID");
  type Report = { rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] };
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const dateRanges = [
    { startDate: current.start, endDate: current.end, name: "current" },
    { startDate: previous.start, endDate: previous.end, name: "previous" },
  ];
  const [all, organic] = await Promise.all([
    googleJson<Report>(url, { method: "POST", body: JSON.stringify({ dateRanges, metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "keyEvents" }] }) }),
    googleJson<Report>(url, {
      method: "POST",
      body: JSON.stringify({
        dateRanges,
        metrics: [{ name: "keyEvents" }],
        dimensionFilter: { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: "Organic Search" } } },
      }),
    }),
  ]);
  const values = (r: Report, name: string) => r.rows?.find((x) => x.dimensionValues?.[0]?.value === name)?.metricValues.map((m) => Number(m.value)) ?? [];
  const totals = (name: string): WebsiteTotals => {
    const a = values(all, name);
    const o = values(organic, name);
    return { users: a[0] ?? 0, sessions: a[1] ?? 0, keyEvents: a[2] ?? 0, organicEnquiries: o[0] ?? 0 };
  };
  return { current: totals("current"), previous: totals("previous") };
}

export interface AdsTotals {
  cost: number;
  clicks: number;
  conversions: number;
  roas: number;
  currency: string;
}

/** Google Ads account totals for one date range */
export async function adsTotals(customerId: string, period: Period): Promise<AdsTotals> {
  const id = customerId.replace(/-/g, "");
  if (!/^\d{10}$/.test(id)) throw new AgencyGoogleError("api_error", "Invalid Google Ads customer ID");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period.start) || !/^\d{4}-\d{2}-\d{2}$/.test(period.end)) throw new AgencyGoogleError("api_error", "Invalid date range");
  type Row = { customer?: { currencyCode?: string }; metrics?: { costMicros?: string; clicks?: string; conversions?: number; conversionsValue?: number } };
  const rows = await adsSearch<Row>(
    id,
    `SELECT customer.currency_code, metrics.cost_micros, metrics.clicks, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${period.start}' AND '${period.end}'`
  );
  const r = rows[0];
  const cost = Number(r?.metrics?.costMicros ?? 0) / 1_000_000;
  const value = Number(r?.metrics?.conversionsValue ?? 0);
  return {
    cost,
    clicks: Number(r?.metrics?.clicks ?? 0),
    conversions: Number(r?.metrics?.conversions ?? 0),
    roas: cost > 0 ? value / cost : 0,
    currency: r?.customer?.currencyCode || "GBP",
  };
}

export interface DailyPoint {
  /** YYYY-MM-DD */
  date: string;
  value: number;
}

/** Search Console clicks and impressions per day (days with no data are missing) */
export async function searchConsoleDaily(siteUrl: string, period: Period): Promise<{ clicks: DailyPoint[]; impressions: DailyPoint[] }> {
  const d = await googleJson<{ rows?: { keys: string[]; clicks: number; impressions: number }[] }>(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    { method: "POST", body: JSON.stringify({ startDate: period.start, endDate: period.end, dimensions: ["date"], rowLimit: 1000 }) }
  );
  const rows = d.rows || [];
  return {
    clicks: rows.map((r) => ({ date: r.keys[0], value: r.clicks })),
    impressions: rows.map((r) => ({ date: r.keys[0], value: r.impressions })),
  };
}

/** GA4 visits (sessions) per day */
export async function analyticsDailySessions(propertyId: string, period: Period): Promise<DailyPoint[]> {
  if (!/^\d+$/.test(propertyId)) throw new AgencyGoogleError("api_error", "Invalid GA4 property ID");
  const d = await googleJson<{ rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }>(
    `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    {
      method: "POST",
      body: JSON.stringify({ dateRanges: [{ startDate: period.start, endDate: period.end }], dimensions: [{ name: "date" }], metrics: [{ name: "sessions" }], limit: 1000 }),
    }
  );
  return (d.rows || []).map((r) => {
    const v = r.dimensionValues[0].value; // YYYYMMDD
    return { date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, value: Number(r.metricValues[0].value) };
  });
}
