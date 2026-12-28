/**
 * Server-only: asks Claude which searches a client's pages could target.
 *
 * Boundary: Claude is given only public page text (titles, descriptions and
 * headings from the latest website audit) and the team's written brief. It is
 * never given Search Console, Analytics or Ads data.
 */

import { createAdminSupabaseClient } from "./supabase";
import { callJson } from "./agent/call";
import { normaliseKeyword } from "./keywords";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

const SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          keyword: { type: "string" },
          page: { type: "string" },
          reason: { type: "string" },
        },
        required: ["keyword", "page", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["suggestions"],
  additionalProperties: false,
};

const SYSTEM = `You suggest search phrases a UK business's website pages could target.
You are given the public text of the site's pages (address, title, description, main headings) and a short business brief.
Rules:
- Suggest phrases real UK customers would type into Google when looking for what the business sells or does. 2 to 6 words, lower case, UK spelling.
- Each phrase must match what a specific page is genuinely about. Use that page's address as "page", exactly as given. If no page fits, use the home page address and say a new page may be needed.
- Do not suggest the business's own name, or phrases about services the business doesn't offer.
- Give a short, plain reason (under 140 characters).
- Suggest up to 25. Fewer, better phrases are better than many.`;

interface Suggestion {
  keyword: string;
  page: string;
  reason: string;
}

export async function suggestKeywords(clientId: string): Promise<{ suggestions: Suggestion[] } | { error: string }> {
  if (await isClientPaused(clientId)) return { error: PAUSED_MESSAGE };
  const supabase = createAdminSupabaseClient();
  const { data: audit } = await supabase
    .from("site_audits")
    .select("id, start_url")
    .eq("scramble_user_id", clientId)
    .eq("status", "done")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!audit) return { error: "Run a website audit first so the agent can read the site's pages." };

  const [{ data: pages }, { data: workspace }] = await Promise.all([
    supabase.from("site_audit_pages").select("url, title, meta_description, h1, status, noindex").eq("audit_id", audit.id).limit(60),
    supabase.from("client_workspace").select("brief").eq("scramble_user_id", clientId).maybeSingle(),
  ]);
  const live = (pages ?? []).filter((p) => p.status === 200 && !p.noindex);
  if (live.length === 0) return { error: "The latest audit found no pages to read." };

  const brief = (workspace?.brief ?? {}) as Record<string, unknown>;
  const briefText = ["description", "targetAudience", "serviceArea", "keyServices", "businessGoals"]
    .map((k) => (typeof brief[k] === "string" && brief[k] ? `${k}: ${String(brief[k]).slice(0, 600)}` : ""))
    .filter(Boolean)
    .join("\n");

  const pageText = live
    .map((p) => `${p.url}\n  title: ${p.title ?? ""}\n  description: ${p.meta_description ?? ""}\n  headings: ${((p.h1 as string[]) ?? []).join(" | ")}`)
    .join("\n");

  try {
    const { data } = await callJson<{ suggestions: Suggestion[] }>({
      model: "claude-sonnet-5-5",
      system: SYSTEM,
      prompt: `Business brief:\n${briefText || "(none written yet)"}\n\nPages:\n${pageText}`,
      schema: SCHEMA,
      maxTokens: 4000,
    });
    const known = new Set(live.map((p) => p.url));
    const seen = new Set<string>();
    const suggestions: Suggestion[] = [];
    for (const s of data.suggestions ?? []) {
      const keyword = normaliseKeyword(String(s.keyword ?? ""));
      if (!keyword || keyword.length > 120 || seen.has(keyword)) continue;
      seen.add(keyword);
      suggestions.push({ keyword, page: known.has(s.page) ? s.page : audit.start_url, reason: String(s.reason ?? "").slice(0, 200) });
    }
    return { suggestions: suggestions.slice(0, 25) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "The agent couldn't suggest searches just now." };
  }
}
