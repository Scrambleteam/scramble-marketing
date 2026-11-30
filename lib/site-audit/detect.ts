/**
 * Server-only: guesses what a website is built on from its public pages.
 * Read-only: fetches the home page and one well-known address.
 */

import { auditFetch } from "./fetch";
import type { Platform } from "../site-connection";

export async function detectPlatform(startUrl: string): Promise<{ platform: Platform; evidence: string } | { error: string }> {
  const home = await auditFetch(startUrl, { timeoutMs: 10_000 });
  if (home.status === 0 || !home.body) return { error: home.error || "The website didn't respond." };
  const html = home.body.toLowerCase();
  const generator = (html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i)?.[1] || "").toLowerCase();

  if (html.includes("cdn.shopify.com") || html.includes("shopify.theme") || generator.includes("shopify")) return { platform: "shopify", evidence: "Shopify scripts found on the page" };
  if (html.includes("data-wf-site") || html.includes("data-wf-page") || html.includes("assets.website-files.com") || generator.includes("webflow")) return { platform: "webflow", evidence: "Webflow markers found on the page" };
  if (html.includes("static.wixstatic.com") || html.includes("static.parastorage.com") || generator.includes("wix.com")) return { platform: "wix", evidence: "Wix scripts found on the page" };
  if (html.includes("static1.squarespace.com") || html.includes("squarespace-cdn.com") || generator.includes("squarespace")) return { platform: "squarespace", evidence: "Squarespace markers found on the page" };
  if (generator.includes("wordpress") || html.includes("/wp-content/") || html.includes("/wp-includes/")) return { platform: "wordpress", evidence: "WordPress folders found on the page" };

  const origin = new URL(home.url).origin;
  const wp = await auditFetch(`${origin}/wp-json/`, { timeoutMs: 8000 });
  if (wp.status === 200 && /json/i.test(wp.contentType)) return { platform: "wordpress", evidence: "The WordPress API answers at /wp-json/" };

  return { platform: "unknown", evidence: "No known platform found. It may be custom-built or hidden behind a proxy." };
}
