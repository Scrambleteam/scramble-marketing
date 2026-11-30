// A small robots.txt reader: the rules for our audit bot (or for everyone
// if there are none for it), plus any Sitemap lines.

import { AUDIT_BOT } from "./fetch";

export interface Robots {
  disallow: string[];
  allow: string[];
  sitemaps: string[];
}

export function parseRobots(text: string | null): Robots {
  const out: Robots = { disallow: [], allow: [], sitemaps: [] };
  if (!text) return out;

  type Group = { agents: string[]; disallow: string[]; allow: string[] };
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === "sitemap") {
      if (value) out.sitemaps.push(value);
    } else if (key === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], disallow: [], allow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    } else if (current && (key === "disallow" || key === "allow")) {
      (key === "disallow" ? current.disallow : current.allow).push(value);
    }
    lastWasAgent = false;
  }

  const bot = AUDIT_BOT.toLowerCase();
  const mine = groups.find((g) => g.agents.some((a) => a !== "*" && bot.includes(a))) ?? groups.find((g) => g.agents.includes("*"));
  if (mine) {
    out.disallow = mine.disallow.filter(Boolean);
    out.allow = mine.allow.filter(Boolean);
  }
  return out;
}

function matches(rule: string, path: string): boolean {
  // Supports * wildcards and a trailing $
  const re = new RegExp("^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
  return re.test(path);
}

/** The most specific matching rule wins; allow wins a tie */
export function robotsAllows(robots: Robots, pathAndQuery: string): boolean {
  let best = { len: -1, allow: true };
  for (const r of robots.disallow) if (matches(r, pathAndQuery) && r.length > best.len) best = { len: r.length, allow: false };
  for (const r of robots.allow) if (matches(r, pathAndQuery) && r.length >= best.len) best = { len: r.length, allow: true };
  return best.allow;
}

/** True when the whole site is blocked for the bot */
export function blocksEverything(robots: Robots): boolean {
  return !robotsAllows(robots, "/") && !robotsAllows(robots, "/index.html");
}
