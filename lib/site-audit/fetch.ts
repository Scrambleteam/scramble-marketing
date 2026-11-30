/**
 * Server-only: a careful HTTP fetcher for the website audit.
 *
 * Client website addresses come from clients themselves, so every address
 * (and every redirect hop) is checked to be a public website before we
 * connect: no localhost, no private network addresses, no credentials in the
 * URL. Redirects are followed by hand, bodies are size-limited, and each call
 * has a timeout.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const AUDIT_BOT = "ScrambleAuditBot";
export const AUDIT_UA = `${AUDIT_BOT}/1.0 (+https://www.scramblemarketing.co.uk)`;

const MAX_BYTES = 1_500_000;
const MAX_REDIRECTS = 5;

function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb");
}

export async function assertPublicUrl(u: URL): Promise<void> {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http and https addresses can be audited");
  if (u.username || u.password) throw new Error("Addresses with a login in them can't be audited");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("That address isn't a public website");
  }
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addresses.length === 0 || addresses.some((a) => isPrivateIp(a.address))) {
    throw new Error("That address isn't a public website");
  }
}

export interface Hop {
  from: string;
  to: string;
  status: number;
}

export interface AuditResponse {
  /** The address that finally answered */
  url: string;
  /** 0 means no response (timeout, DNS or connection error) */
  status: number;
  hops: Hop[];
  contentType: string;
  headers: Record<string, string>;
  /** Only read for html, xml and text responses; truncated at 1.5 MB */
  body: string | null;
  ms: number;
  error?: string;
}

const READABLE = /(text\/|application\/xml|application\/xhtml|application\/json)/i;

export async function auditFetch(startUrl: string, opts: { timeoutMs?: number; readBody?: boolean } = {}): Promise<AuditResponse> {
  const started = Date.now();
  const hops: Hop[] = [];
  let current = startUrl;

  try {
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      const u = new URL(current);
      await assertPublicUrl(u);

      const res = await fetch(u, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": AUDIT_UA, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
        cache: "no-store",
      });

      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        const next = new URL(res.headers.get("location") as string, u).toString();
        hops.push({ from: current, to: next, status: res.status });
        await res.body?.cancel().catch(() => {});
        current = next;
        continue;
      }

      const contentType = res.headers.get("content-type") || "";
      let body: string | null = null;
      if (opts.readBody !== false && READABLE.test(contentType) && res.body) {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (size < MAX_BYTES) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          chunks.push(value);
          size += value.length;
        }
        await reader.cancel().catch(() => {});
        body = Buffer.concat(chunks).toString("utf8");
      } else {
        await res.body?.cancel().catch(() => {});
      }

      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
      return { url: current, status: res.status, hops, contentType, headers, body, ms: Date.now() - started };
    }
    return { url: current, status: 0, hops, contentType: "", headers: {}, body: null, ms: Date.now() - started, error: "Too many redirects" };
  } catch (err) {
    const message = err instanceof Error ? (err.name === "TimeoutError" ? "Timed out" : err.message) : "Request failed";
    return { url: current, status: 0, hops, contentType: "", headers: {}, body: null, ms: Date.now() - started, error: message };
  }
}
