// Turns the team's activity log into short, plain sentences for the client's
// "Work in progress" tab. Only finished work is shown: anything internal
// (prospect decisions, agent runs, drafts, "not suitable", record-keeping) is
// dropped. Client-safe (no server imports); used by the client API and the
// admin "View as client" preview so both show exactly the same.

export type ActivityAreaKey = "seo" | "keywords" | "backlinks" | "audit";

export interface WorkItem {
  id: string;
  created_at: string;
  area: ActivityAreaKey;
  /** One plain sentence, e.g. "Listed your business on Yell" */
  text: string;
}

const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  }
};

const firstUpper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The client sentence for one log entry, or null if it isn't finished client work */
export function clientSentence(area: string | null, content: string): string | null {
  const c = content.trim();
  let m: RegExpMatchArray | null;
  switch (area) {
    case "backlinks":
      if ((m = c.match(/^(.+?): Live\b/))) return /\bpage$/i.test(m[1]) ? `Set up your ${m[1]}` : `Listed your business on ${m[1]}`;
      if ((m = c.match(/^(.+?): Waiting for verification\b/))) return `Submitted your ${m[1]} listing, now waiting for verification`;
      if ((m = c.match(/^Link is live on (\S+)/))) return `A new link to your website went live on ${domainOf(m[1])}`;
      if ((m = c.match(/^Logged outreach to (\S+)/))) return `Contacted ${domainOf(m[1])} about featuring your business`;
      return null;
    case "audit":
      if ((m = c.match(/^Audited \S+: (\d+) pages? checked/))) return `Checked ${m[1]} pages of your website for problems`;
      return null;
    case "seo":
      if ((m = c.match(/Marked "(.+?)" as done/))) return `Fixed on your website: ${firstUpper(m[1]).replace(/\.$/, "")}`;
      if (/^Ran the SEO analysis/.test(c)) return "Reviewed your website for search improvements";
      return null;
    case "keywords":
      if ((m = c.match(/^Approved the search "(.+?)"/))) return `Added "${m[1]}" to the searches we're working on for you`;
      return null;
    default:
      return null;
  }
}

/** Newest first; repeated sentences are shown once (the newest) */
export function toWorkItems(rows: { id: string; created_at: string; area: string | null; content: string }[], limit = 20): WorkItem[] {
  const seen = new Set<string>();
  const out: WorkItem[] = [];
  for (const r of rows) {
    const text = clientSentence(r.area, r.content);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ id: r.id, created_at: r.created_at, area: r.area as ActivityAreaKey, text });
    if (out.length >= limit) break;
  }
  return out;
}
