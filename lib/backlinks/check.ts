/**
 * Server-only: checks whether recorded backlinks are still on their pages.
 *
 * Fetches the linking page with the audit's careful fetcher (public sites only,
 * size and time limits), looks for a link to the client's site, and records the
 * anchor text and whether it is follow or nofollow. A link is only marked lost
 * after two checks in a row where the page loaded but the link wasn't there, so
 * one bad day doesn't count. Pages that block us or don't load change nothing.
 */

import { logActivity } from "../activity";
import type { SupabaseClient } from "@supabase/supabase-js";
import { auditFetch } from "@/lib/site-audit/fetch";
import type { Rel } from "./record";
import { isClientPaused, pausedClientIds } from "@/lib/client-accounts";

const LOST_AFTER_MISSES = 2;
const STALE_DAYS = 7;

export type CheckOutcome =
  | { kind: "found"; targetUrl: string; anchor: string; rel: Rel }
  | { kind: "missing"; detail: string }
  | { kind: "unreachable"; detail: string };

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** The client's site host(s) from the client record and the approved listing details */
export function clientHosts(values: (string | null | undefined)[]): string[] {
  const hosts = new Set<string>();
  for (const v of values) {
    if (!v) continue;
    const raw = v.startsWith("sc-domain:") ? v.slice(10) : v;
    try {
      hosts.add(bare(new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname));
    } catch {
      // not an address
    }
  }
  return [...hosts].filter(Boolean);
}

const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
};

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");

function relOf(relAttr: string | null, pageNofollow: boolean): Rel {
  const parts = (relAttr ?? "").toLowerCase().split(/\s+/);
  if (parts.includes("sponsored")) return "sponsored";
  if (parts.includes("ugc")) return "ugc";
  if (parts.includes("nofollow") || pageNofollow) return "nofollow";
  return "follow";
}

/** Finds the best link to the client's site in a page (a followed link beats a nofollow one) */
export function findLink(html: string, pageUrl: string, hosts: string[], headerRobots = ""): CheckOutcome {
  const robotsMeta = html.match(/<meta[^>]+name\s*=\s*["']?robots["']?[^>]*>/i)?.[0] ?? "";
  const pageNofollow = /nofollow/i.test(attr(robotsMeta, "content") ?? "") || /nofollow/i.test(headerRobots);
  let best: { targetUrl: string; anchor: string; rel: Rel } | null = null;

  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const tag = ` ${m[1]}`;
    const href = attr(tag, "href");
    if (!href) continue;
    let target: URL;
    try {
      target = new URL(decode(href), pageUrl);
    } catch {
      continue;
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") continue;
    const host = bare(target.hostname);
    if (!hosts.some((h) => host === h || host.endsWith(`.${h}`))) continue;

    const inner = m[2];
    const text = decode(inner.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const img = inner.match(/<img\b[^>]*>/i)?.[0];
    const anchor = (text || (img ? `[image] ${attr(` ${img.slice(4)}`, "alt") ?? ""}`.trim() : "")).slice(0, 200);
    const found = { targetUrl: target.toString().slice(0, 500), anchor, rel: relOf(attr(tag, "rel"), pageNofollow) };
    if (!best || (best.rel !== "follow" && found.rel === "follow")) best = found;
    if (best.rel === "follow") break;
  }

  return best ? { kind: "found", ...best } : { kind: "missing", detail: "Link not on the page" };
}

export async function checkPage(sourceUrl: string, hosts: string[]): Promise<CheckOutcome> {
  if (hosts.length === 0) return { kind: "unreachable", detail: "The client has no website address saved" };
  const res = await auditFetch(sourceUrl, { timeoutMs: 12_000 });
  if (res.status === 404 || res.status === 410) return { kind: "missing", detail: `The page has gone (${res.status})` };
  if (res.status === 0) return { kind: "unreachable", detail: `Couldn't load the page: ${res.error ?? "no response"}` };
  if (res.status === 401 || res.status === 403 || res.status === 429) return { kind: "unreachable", detail: `The site blocked the check (${res.status}). Check by hand` };
  if (res.status >= 400) return { kind: "unreachable", detail: `The page answered ${res.status}` };
  if (!res.body) return { kind: "unreachable", detail: "The page isn't HTML" };
  const outcome = findLink(res.body, res.url, hosts, res.headers["x-robots-tag"] ?? "");
  // Some sites (Facebook, Google Maps, many directories) build their links with JavaScript
  if (outcome.kind === "missing" && res.body.length < 20_000 && /<script/i.test(res.body)) {
    return { kind: "missing", detail: "Link not found. The page may load its links with JavaScript: check by hand" };
  }
  return outcome;
}

interface Row {
  id: string;
  scramble_user_id: string;
  source_url: string;
  status: "pending" | "live" | "lost";
  first_live_at: string | null;
  misses: number;
}

/** Checks one recorded link and saves the result. Returns the new status. */
export async function checkAndSave(supabase: SupabaseClient, row: Row, hosts: string[]): Promise<string> {
  const outcome = await checkPage(row.source_url, hosts);
  const now = new Date().toISOString();
  let update: Record<string, unknown> = { last_checked_at: now };

  if (outcome.kind === "found") {
    update = {
      ...update,
      status: "live",
      target_url: outcome.targetUrl,
      anchor_text: outcome.anchor || null,
      rel: outcome.rel,
      first_live_at: row.first_live_at ?? now,
      lost_at: null,
      misses: 0,
      check_result: "Link found",
    };
  } else if (outcome.kind === "missing") {
    const misses = row.misses + 1;
    update = { ...update, misses, check_result: outcome.detail };
    if (row.status === "live" && misses >= LOST_AFTER_MISSES) update = { ...update, status: "lost", lost_at: now };
    else if (row.status === "live") update.check_result = `${outcome.detail} (checking again before marking it lost)`;
  } else {
    update.check_result = outcome.detail;
  }

  await supabase.from("client_backlinks").update(update).eq("id", row.id);
  const status = (update.status as string) ?? row.status;
  // New and lost links go in the client's activity timeline
  if (status !== row.status && (status === "live" || status === "lost")) {
    await logActivity(
      supabase,
      row.scramble_user_id,
      "backlinks",
      status === "live"
        ? `Link is live on ${row.source_url}${update.rel ? ` (${update.rel})` : ""}${update.anchor_text ? `, anchor text "${update.anchor_text}"` : ""}`
        : `Link lost on ${row.source_url}: ${outcome.kind === "missing" ? outcome.detail : "no longer found"}`,
      "Link check"
    );
  }
  return status;
}

const SELECT = "id, scramble_user_id, source_url, status, first_live_at, misses";

/** Hosts per client, from the client record and the listing details */
async function hostsFor(supabase: SupabaseClient, clientIds: string[]): Promise<Map<string, string[]>> {
  const [{ data: clients }, { data: profiles }] = await Promise.all([
    supabase.from("scramble_users").select("id, website_domain, site_url").in("id", clientIds),
    supabase.from("client_listing_profiles").select("scramble_user_id, details").in("scramble_user_id", clientIds),
  ]);
  const site = new Map((profiles ?? []).map((p) => [p.scramble_user_id as string, (p.details as Record<string, string>)?.website]));
  return new Map((clients ?? []).map((c) => [c.id as string, clientHosts([c.website_domain, c.site_url, site.get(c.id)])]));
}

async function runRows(supabase: SupabaseClient, rows: Row[], deadline: number) {
  const hosts = await hostsFor(supabase, [...new Set(rows.map((r) => r.scramble_user_id))]);
  const results = { checked: 0, live: 0, lost: 0, skipped: 0 };
  let i = 0;
  const worker = async () => {
    while (i < rows.length) {
      const row = rows[i++];
      if (Date.now() > deadline) {
        results.skipped++;
        continue;
      }
      const status = await checkAndSave(supabase, row, hosts.get(row.scramble_user_id) ?? []);
      results.checked++;
      if (status === "live") results.live++;
      if (status === "lost") results.lost++;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return results;
}

/** Check links for one client now (all of them, or one) */
export async function checkClientLinks(supabase: SupabaseClient, clientId: string, linkId?: string) {
  if (await isClientPaused(clientId, supabase)) return runRows(supabase, [], Date.now());
  let q = supabase.from("client_backlinks").select(SELECT).eq("scramble_user_id", clientId);
  if (linkId) q = q.eq("id", linkId);
  const { data } = await q.order("last_checked_at", { ascending: true, nullsFirst: true }).limit(60);
  return runRows(supabase, (data ?? []) as Row[], Date.now() + 45_000);
}

/** The daily job: links not checked in the last week, oldest first, for up to about 45 seconds */
export async function checkDueLinks(supabase: SupabaseClient) {
  const cutoff = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from("client_backlinks")
    .select(SELECT)
    .or(`last_checked_at.is.null,last_checked_at.lt.${cutoff}`)
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(150);
  // Paused clients are skipped until they're resumed
  const paused = await pausedClientIds(supabase);
  const due = ((data ?? []) as Row[]).filter((r) => !paused.has((r as unknown as { scramble_user_id: string }).scramble_user_id));
  return runRows(supabase, due, Date.now() + 45_000);
}
