/**
 * Turns what the crawler saw into findings: plain checks on real data, no
 * guessing. Pure functions (no network), so they are easy to test.
 */

import type { CrawlResult, PageData } from "./crawl";

export type Severity = "critical" | "important" | "minor";

export type FindingType =
  | "broken_link"
  | "https_not_enforced"
  | "robots_blocks_all"
  | "noindex"
  | "hidden_text"
  | "no_sitemap"
  | "sitemap_bad_urls"
  | "title_missing"
  | "title_duplicate"
  | "meta_missing"
  | "h1_missing"
  | "canonical_other"
  | "www_inconsistent"
  | "title_length"
  | "meta_duplicate"
  | "meta_long"
  | "h1_multiple"
  | "thin_content"
  | "images_no_alt"
  | "slow_page"
  | "redirect_chain";

export interface FindingItem {
  url: string;
  detail?: string;
}

export interface Finding {
  type: FindingType;
  severity: Severity;
  label: string;
  /** What to do about it, in plain English */
  recommendation: string;
  count: number;
  /** Up to 25 examples */
  items: FindingItem[];
}

export const FINDING_INFO: Record<FindingType, { severity: Severity; label: (n: number) => string; recommendation: string }> = {
  broken_link: { severity: "critical", label: (n) => `${n} broken page${n === 1 ? "" : "s"} linked from the site`, recommendation: "Fix or remove the links pointing at these addresses, or redirect them to the right page. Visitors and Google hit dead ends otherwise." },
  https_not_enforced: { severity: "critical", label: () => "The insecure (http) version of the site isn’t redirected to https", recommendation: "Redirect all http:// addresses to https:// so Google indexes one secure version." },
  robots_blocks_all: { severity: "critical", label: () => "robots.txt blocks the whole site", recommendation: "Remove the rule that blocks everything (Disallow: /) unless the site is meant to be hidden from search." },
  noindex: { severity: "critical", label: (n) => `${n} page${n === 1 ? " is" : "s are"} set to noindex (hidden from Google)`, recommendation: "Check each is meant to be hidden. If not, remove the noindex tag so it can appear in search." },
  hidden_text: { severity: "critical", label: (n) => `${n} page${n === 1 ? " has" : "s have"} text hidden from visitors`, recommendation: "Remove text that is hidden from visitors (placed off-screen, shrunk to nothing or made invisible). Google treats hidden keyword text as spam and can push pages down or remove them from results. Put useful content where visitors can see it instead." },
  no_sitemap: { severity: "important", label: () => "No XML sitemap found", recommendation: "Create an XML sitemap listing the site’s pages, mention it in robots.txt, and submit it in Search Console." },
  sitemap_bad_urls: { severity: "important", label: (n) => `${n} address${n === 1 ? "" : "es"} in the sitemap don’t load properly`, recommendation: "Remove broken or redirecting addresses from the sitemap, or fix the pages. The sitemap should list only live, indexable pages." },
  title_missing: { severity: "important", label: (n) => `${n} page${n === 1 ? " has" : "s have"} no title`, recommendation: "Give each page a unique title of about 50 to 60 characters that includes its main keyword." },
  title_duplicate: { severity: "important", label: (n) => `${n} page${n === 1 ? " shares" : "s share"} a title with another page`, recommendation: "Write a distinct title for each page so Google can tell them apart." },
  meta_missing: { severity: "important", label: (n) => `${n} page${n === 1 ? " has" : "s have"} no meta description`, recommendation: "Write a unique description of about 120 to 155 characters for each page that makes people want to click." },
  h1_missing: { severity: "important", label: (n) => `${n} page${n === 1 ? " has" : "s have"} no main heading (H1)`, recommendation: "Add one clear H1 heading to each page that describes what it is about." },
  canonical_other: { severity: "important", label: (n) => `${n} page${n === 1 ? " points" : "s point"} to a different page as the main version`, recommendation: "Check the canonical tag on each. If a page should rank in its own right, its canonical should point to itself." },
  www_inconsistent: { severity: "important", label: () => "Both the www and non-www versions of the site load separately", recommendation: "Pick one version and redirect the other to it, so Google doesn’t see duplicate sites." },
  title_length: { severity: "minor", label: (n) => `${n} page title${n === 1 ? " is" : "s are"} too long or too short`, recommendation: "Aim for titles of about 30 to 60 characters, so they show fully in search results." },
  meta_duplicate: { severity: "minor", label: (n) => `${n} page${n === 1 ? " shares" : "s share"} a meta description with another page`, recommendation: "Give each page its own description." },
  meta_long: { severity: "minor", label: (n) => `${n} meta description${n === 1 ? " is" : "s are"} too long`, recommendation: "Keep descriptions under about 160 characters so they aren’t cut off in search results." },
  h1_multiple: { severity: "minor", label: (n) => `${n} page${n === 1 ? " has" : "s have"} more than one H1 heading`, recommendation: "Use a single H1 per page and use H2 and H3 for the sections beneath it." },
  thin_content: { severity: "minor", label: (n) => `${n} page${n === 1 ? " has" : "s have"} very little text`, recommendation: "Add useful content (at least a few hundred words where it makes sense), or consider whether the page needs to exist." },
  images_no_alt: { severity: "minor", label: (n) => `${n} page${n === 1 ? " has" : "s have"} images with no alt text`, recommendation: "Add short, descriptive alt text to meaningful images. It helps accessibility and image search." },
  slow_page: { severity: "minor", label: (n) => `${n} page${n === 1 ? " is" : "s are"} slow to respond`, recommendation: "Look at hosting, image sizes and caching. Slow pages lose visitors and can rank lower." },
  redirect_chain: { severity: "minor", label: (n) => `${n} address${n === 1 ? " goes" : "es go"} through more than one redirect`, recommendation: "Point links and redirects straight at the final address, to save time and keep link value." },
};

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, important: 1, minor: 2 };

function make(type: FindingType, items: FindingItem[]): Finding | null {
  if (items.length === 0) return null;
  const info = FINDING_INFO[type];
  return { type, severity: info.severity, label: info.label(items.length), recommendation: info.recommendation, count: items.length, items: items.slice(0, 25) };
}

const okPage = (p: PageData) => p.status === 200 && p.isHtml;
const clean = (u: string) => u.replace(/\/index\.html?$/i, "/").replace(/\/$/, "");

export function buildFindings(crawl: CrawlResult): Finding[] {
  const pages = crawl.pages;
  const html = pages.filter(okPage);
  const out: (Finding | null)[] = [];

  // Site-level
  if (crawl.https === false) out.push(make("https_not_enforced", [{ url: crawl.startUrl, detail: "http:// does not redirect to https://" }]));
  if (crawl.robots.blocksAll) out.push(make("robots_blocks_all", [{ url: new URL(crawl.startUrl).origin + "/robots.txt" }]));
  if (!crawl.sitemap.found) out.push(make("no_sitemap", [{ url: new URL(crawl.startUrl).origin + "/sitemap.xml", detail: "Not found" }]));
  if (crawl.www.consistent === false) out.push(make("www_inconsistent", [{ url: crawl.startUrl, detail: crawl.www.detail }]));

  // Broken pages that something links to (or that the sitemap lists)
  out.push(make("broken_link", pages
    .filter((p) => !p.blockedByRobots && (p.status >= 400 || p.status === 0) && p.linkedFrom.length > 0)
    .map((p) => ({ url: p.url, detail: `${p.status === 0 ? p.error || "No response" : `Status ${p.status}`}, linked from ${p.linkedFrom.map(clean).join(", ")}` }))));
  out.push(make("sitemap_bad_urls", pages
    .filter((p) => p.inSitemap && !p.blockedByRobots && (p.status !== 200 || p.redirectHops > 0))
    .map((p) => ({ url: p.url, detail: p.status === 200 ? `Redirects to ${p.finalUrl}` : p.status === 0 ? p.error || "No response" : `Status ${p.status}` }))));
  out.push(make("redirect_chain", pages.filter((p) => p.redirectHops >= 2).map((p) => ({ url: p.url, detail: `${p.redirectHops} redirects, ends at ${p.finalUrl}` }))));

  // Page-level
  out.push(make("hidden_text", html.filter((p) => p.hiddenText.length > 0).map((p) => ({ url: p.url, detail: `${p.hiddenText.reduce((n, h) => n + h.chars, 0)} characters hidden, starting: “${p.hiddenText[0].sample}”` }))));
  out.push(make("noindex", html.filter((p) => p.noindex).map((p) => ({ url: p.url }))));
  out.push(make("title_missing", html.filter((p) => !p.title).map((p) => ({ url: p.url }))));
  out.push(make("meta_missing", html.filter((p) => !p.metaDescription).map((p) => ({ url: p.url }))));
  out.push(make("h1_missing", html.filter((p) => p.h1.length === 0).map((p) => ({ url: p.url }))));
  out.push(make("h1_multiple", html.filter((p) => p.h1.length > 1).map((p) => ({ url: p.url, detail: `${p.h1.length} H1 headings` }))));
  out.push(make("canonical_other", html.filter((p) => p.canonical && clean(p.canonical) !== clean(p.finalUrl) && clean(p.canonical) !== clean(p.url)).map((p) => ({ url: p.url, detail: `Canonical is ${p.canonical}` }))));
  out.push(make("title_length", html.filter((p) => p.title && (p.title.length > 60 || p.title.length < 20)).map((p) => ({ url: p.url, detail: `${p.title!.length} characters` }))));
  out.push(make("meta_long", html.filter((p) => p.metaDescription && p.metaDescription.length > 160).map((p) => ({ url: p.url, detail: `${p.metaDescription!.length} characters` }))));
  out.push(make("thin_content", html.filter((p) => p.wordCount < 150).map((p) => ({ url: p.url, detail: `${p.wordCount} words` }))));
  out.push(make("images_no_alt", html.filter((p) => p.imagesNoAlt > 0).map((p) => ({ url: p.url, detail: `${p.imagesNoAlt} of ${p.imagesTotal} images` }))));
  out.push(make("slow_page", html.filter((p) => p.ms > 2500).map((p) => ({ url: p.url, detail: `${(p.ms / 1000).toFixed(1)} seconds` }))));

  // Duplicates
  const dupes = (pick: (p: PageData) => string | null) => {
    const groups = new Map<string, PageData[]>();
    for (const p of html) {
      const v = pick(p)?.toLowerCase();
      if (v) groups.set(v, [...(groups.get(v) ?? []), p]);
    }
    return [...groups.values()].filter((g) => g.length > 1).flatMap((g) => g.map((p) => ({ url: p.url, detail: `Same as ${g.filter((x) => x !== p).slice(0, 2).map((x) => clean(x.url)).join(", ")}` })));
  };
  out.push(make("title_duplicate", dupes((p) => p.title)));
  out.push(make("meta_duplicate", dupes((p) => p.metaDescription)));

  return (out.filter(Boolean) as Finding[]).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.count - a.count);
}

export function summarise(findings: Finding[], crawl: CrawlResult) {
  return {
    pages_crawled: crawl.pages.length,
    truncated: crawl.truncated,
    critical: findings.filter((f) => f.severity === "critical").reduce((n, f) => n + f.count, 0),
    important: findings.filter((f) => f.severity === "important").reduce((n, f) => n + f.count, 0),
    minor: findings.filter((f) => f.severity === "minor").reduce((n, f) => n + f.count, 0),
    issue_types: findings.length,
    sitemap_urls: crawl.sitemap.urlCount,
    robots_found: crawl.robots.found,
  };
}
