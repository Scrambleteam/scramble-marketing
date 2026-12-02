/**
 * Server-only: crawls ONE client website (their own address) politely and
 * records what it finds on each page. It respects robots.txt, stays on the
 * same site, uses a few connections at a time, and stops at a page and time
 * limit. Reads only; it never changes anything on the site.
 */

import * as cheerio from "cheerio";
import { auditFetch } from "./fetch";
import { Robots, blocksEverything, parseRobots, robotsAllows } from "./robots";

export const MAX_PAGES = 150;
export const TIME_BUDGET_MS = 45_000;
const CONCURRENCY = 5;
const SITEMAP_SEEDS = 40;
const SITEMAP_URL_CAP = 500;

export interface PageData {
  url: string;
  status: number;
  finalUrl: string;
  redirectHops: number;
  ms: number;
  isHtml: boolean;
  title: string | null;
  metaDescription: string | null;
  h1: string[];
  canonical: string | null;
  noindex: boolean;
  wordCount: number;
  imagesTotal: number;
  imagesNoAlt: number;
  /** Text hidden from visitors with inline styles (off-screen, zero-size, invisible); only inline styles can be seen */
  hiddenText: { chars: number; sample: string }[];
  error?: string;
  blockedByRobots?: boolean;
  /** Up to three pages that link here */
  linkedFrom: string[];
  inSitemap: boolean;
}

export interface CrawlResult {
  startUrl: string;
  pages: PageData[];
  truncated: boolean;
  robots: { found: boolean; blocksAll: boolean };
  sitemap: { found: boolean; urlCount: number };
  /** null = couldn't tell */
  https: boolean | null;
  www: { consistent: boolean | null; detail?: string };
}

/**
 * Looks for text that is hidden from visitors but left in the page for search engines:
 * pushed far off-screen, shrunk to nothing, made transparent, or hidden while holding a long
 * list of keywords. Only inline styles are checked (the crawler doesn't read stylesheets),
 * so this finds the common, obvious cases and nothing more.
 */
export function findHiddenText($: cheerio.CheerioAPI): { chars: number; sample: string }[] {
  const found: { chars: number; sample: string }[] = [];
  $("[style]").each((_, el) => {
    if (found.length >= 5) return false;
    const style = ($(el).attr("style") || "").toLowerCase().replace(/\s+/g, "");
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (text.length < 40) return;

    const offscreen = /(left|top|right|bottom|text-indent|margin-left|margin-top):-\d{4,}(px|em|rem)/.test(style);
    const tiny = /(font-size:0(px|em|rem)?(;|$)|(height|width):[01]px.*overflow:hidden|(overflow:hidden.*(height|width):[01]px)|clip:rect\(0)/.test(style) && /(position:absolute|position:fixed)/.test(style);
    const invisible = /(opacity:0(;|$)|color:transparent)/.test(style);
    // display:none and visibility:hidden are normal for menus and pop-ups, so only count a long, keyword-style list
    const hiddenList = /(display:none|visibility:hidden)/.test(style) && text.length >= 300 && (text.match(/,/g) || []).length >= 8;
    // an interactive element (form, button, link menu) hidden off-screen is a skip link or similar, not keyword text
    const interactive = $(el).find("a, button, input, select, textarea, form").length > 0 && !hiddenList;

    if ((offscreen || tiny || invisible || hiddenList) && !interactive) found.push({ chars: text.length, sample: text.slice(0, 140) });
  });
  return found;
}

const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|ico|pdf|zip|mp4|mp3|css|js|json|xml|txt|woff2?|ttf|docx?|xlsx?|pptx?)(\?|$)/i;
const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function normalise(u: URL): string {
  u.hash = "";
  u.hostname = u.hostname.toLowerCase();
  // /index.html and / are the same page on almost every site: crawl it once, so it
  // isn't reported as a duplicate of itself or as pointing somewhere else
  u.pathname = u.pathname.replace(/\/index\.html?$/i, "/");
  return u.toString();
}

function locs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s][^<]*?)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
}

async function readSitemaps(origin: string, robots: Robots, host: string): Promise<string[]> {
  const start = robots.sitemaps.length ? robots.sitemaps.slice(0, 3) : [`${origin}/sitemap.xml`];
  const urls: string[] = [];
  const todo = [...start];
  let fetched = 0;
  while (todo.length && fetched < 6 && urls.length < SITEMAP_URL_CAP) {
    const res = await auditFetch(todo.shift() as string, { timeoutMs: 8000 });
    fetched++;
    if (res.status !== 200 || !res.body) continue;
    const found = locs(res.body);
    if (/<sitemapindex/i.test(res.body)) todo.push(...found.slice(0, 5));
    else urls.push(...found);
  }
  return urls
    .filter((u) => {
      try {
        return bare(new URL(u).hostname) === bare(host);
      } catch {
        return false;
      }
    })
    .slice(0, SITEMAP_URL_CAP);
}

export async function crawlSite(startInput: string): Promise<CrawlResult> {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const start = new URL(startInput);
  const origin = start.origin;
  const host = start.hostname;

  // Site-level checks, in parallel
  const robotsRes = await auditFetch(`${origin}/robots.txt`, { timeoutMs: 8000 });
  const robotsFound = robotsRes.status === 200 && !!robotsRes.body;
  const robots = parseRobots(robotsFound ? robotsRes.body : null);

  const altHost = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
  const [sitemapUrls, httpRes, altRes] = await Promise.all([
    readSitemaps(origin, robots, host),
    start.protocol === "https:" ? auditFetch(`http://${host}/`, { timeoutMs: 8000, readBody: false }) : Promise.resolve(null),
    auditFetch(`${start.protocol}//${altHost}/`, { timeoutMs: 8000, readBody: false }),
  ]);

  let https: boolean | null = null;
  if (start.protocol === "http:") https = false;
  else if (httpRes && httpRes.status !== 0) https = new URL(httpRes.url).protocol === "https:";

  const www: CrawlResult["www"] = { consistent: null };
  if (altRes.status !== 0) {
    const landedOn = new URL(altRes.url).hostname;
    www.consistent = bare(landedOn) === bare(host) && landedOn.toLowerCase() === host.toLowerCase();
    if (!www.consistent) www.detail = `${altHost} answers on its own instead of redirecting to ${host}`;
  }

  // Crawl
  const queue: string[] = [];
  const seen = new Set<string>();
  const linkedFrom = new Map<string, string[]>();
  const pages = new Map<string, PageData>();
  const sitemapSet = new Set(sitemapUrls.map((u) => { try { return normalise(new URL(u)); } catch { return u; } }));
  let truncated = false;

  const enqueue = (url: string, from?: string) => {
    if (from) {
      const list = linkedFrom.get(url) ?? [];
      if (list.length < 3 && !list.includes(from)) linkedFrom.set(url, [...list, from]);
    }
    if (seen.has(url)) return;
    if (seen.size >= MAX_PAGES) {
      truncated = true;
      return;
    }
    seen.add(url);
    queue.push(url);
  };

  enqueue(normalise(new URL(start.toString())));
  for (const u of sitemapUrls.slice(0, SITEMAP_SEEDS)) {
    try {
      enqueue(normalise(new URL(u)));
    } catch {
      // ignore bad sitemap entries
    }
  }

  let active = 0;
  const worker = async () => {
    while (Date.now() < deadline) {
      const url = queue.shift();
      if (!url) {
        if (active === 0) return;
        await sleep(50);
        continue;
      }
      active++;
      try {
        const u = new URL(url);
        const base: PageData = {
          url, status: 0, finalUrl: url, redirectHops: 0, ms: 0, isHtml: false, title: null, metaDescription: null,
          h1: [], canonical: null, noindex: false, wordCount: 0, imagesTotal: 0, imagesNoAlt: 0, hiddenText: [],
          linkedFrom: [], inSitemap: sitemapSet.has(url),
        };
        if (!robotsAllows(robots, u.pathname + u.search)) {
          pages.set(url, { ...base, blockedByRobots: true });
          continue;
        }
        const res = await auditFetch(url);
        const page: PageData = { ...base, status: res.status, finalUrl: res.url, redirectHops: res.hops.length, ms: res.ms, error: res.error };
        const isHtml = /text\/html|application\/xhtml/i.test(res.contentType);
        page.isHtml = isHtml;

        if (res.status === 200 && isHtml && res.body) {
          const $ = cheerio.load(res.body);
          page.title = $("head > title").first().text().replace(/\s+/g, " ").trim() || null;
          const metaByName = (name: string) =>
            $("meta").filter((_, el) => ($(el).attr("name") || "").toLowerCase() === name).first().attr("content") || "";
          page.metaDescription = metaByName("description").replace(/\s+/g, " ").trim() || null;
          page.h1 = $("h1").map((_, el) => $(el).text().replace(/\s+/g, " ").trim()).get().filter(Boolean);
          const canonical = $("link").filter((_, el) => ($(el).attr("rel") || "").toLowerCase() === "canonical").first().attr("href");
          page.canonical = canonical ? new URL(canonical, res.url).toString() : null;
          const robotsMeta = metaByName("robots").toLowerCase();
          page.noindex = robotsMeta.includes("noindex") || (res.headers["x-robots-tag"] || "").toLowerCase().includes("noindex");
          const imgs = $("img");
          page.imagesTotal = imgs.length;
          page.imagesNoAlt = imgs.filter((_, el) => $(el).attr("alt") === undefined).length;
          page.hiddenText = findHiddenText($);
          $("script, style, noscript, template").remove();
          page.wordCount = ($("body").text().replace(/\s+/g, " ").trim().match(/\S+/g) || []).length;

          let count = 0;
          $("a[href]").each((_, el) => {
            if (count++ > 300) return false;
            const href = ($(el).attr("href") || "").trim();
            if (!href || href.startsWith("#") || /^(mailto|tel|javascript|sms):/i.test(href)) return;
            try {
              const link = new URL(href, res.url);
              if (!/^https?:$/.test(link.protocol) || bare(link.hostname) !== bare(host) || SKIP_EXT.test(link.pathname + link.search)) return;
              enqueue(normalise(link), url);
            } catch {
              // ignore malformed links
            }
          });
        }
        pages.set(url, page);
        await sleep(100);
      } catch (err) {
        console.error("[site audit] page", err);
      } finally {
        active--;
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (queue.length > 0) truncated = true;

  const list = [...pages.values()].map((p) => ({ ...p, linkedFrom: linkedFrom.get(p.url) ?? [] }));
  return {
    startUrl: start.toString(),
    pages: list,
    truncated,
    robots: { found: robotsFound, blocksAll: blocksEverything(robots) },
    sitemap: { found: sitemapUrls.length > 0, urlCount: sitemapUrls.length },
    https,
    www,
  };
}
