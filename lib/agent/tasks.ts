/**
 * The jobs the agent is being tested on. Each job says what facts to gather
 * for a client, what to ask Claude, and the exact shape of the answer.
 * The agent only writes from the facts we give it; it changes nothing.
 */

import * as cheerio from "cheerio";
import { createAdminSupabaseClient } from "../supabase";
import { auditFetch } from "../site-audit/fetch";
import { approvedKeywordsForAgent } from "../keywords";

// v2: titles job is given the team's approved target searches (keyword + UK volume only)
export const PROMPT_VERSION = "v3";

export { TASK_INFO } from "./task-info";
export type { TaskType } from "./task-info";
import type { TaskType } from "./task-info";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

export interface PageFacts {
  url: string;
  currentTitle: string | null;
  currentDescription: string | null;
  h1: string[];
  headings: string[];
  text: string;
  problem: string;
  /** Searches the team approved for this page, with UK monthly volume. Never rankings or clicks. */
  targetKeywords?: TargetKeyword[];
}

export interface TargetKeyword {
  keyword: string;
  monthlySearches: number | null;
}

export interface ImageFacts {
  pageUrl: string;
  imageUrl: string;
  nearbyText: string;
}

export interface ClientFacts {
  businessName: string;
  website: string;
  description: string;
  audience: string;
  goals: string;
  serviceArea: string;
  keyServices: string;
}

export interface TaskInput {
  client: ClientFacts;
  /** Approved searches with no particular page chosen */
  otherKeywords?: TargetKeyword[];
  pages?: PageFacts[];
  images?: ImageFacts[];
}

const MAX_ITEMS = 6;

async function clientFacts(clientId: string, website: string): Promise<ClientFacts> {
  const supabase = createAdminSupabaseClient();
  const [{ data: user }, { data: ws }] = await Promise.all([
    supabase.from("scramble_users").select("company_name").eq("id", clientId).single(),
    supabase.from("client_workspace").select("brief").eq("scramble_user_id", clientId).maybeSingle(),
  ]);
  const b = (ws?.brief ?? {}) as Record<string, string | number | null>;
  const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
  return {
    businessName: user?.company_name ?? "",
    website,
    description: s("description"),
    audience: s("targetAudience"),
    goals: s("businessGoals"),
    serviceArea: s("serviceArea"),
    keyServices: s("keyServices"),
  };
}

interface AuditRow {
  url: string;
  status: number | null;
  title: string | null;
  meta_description: string | null;
  images_no_alt: number | null;
}

async function latestAudit(clientId: string): Promise<{ startUrl: string; rows: AuditRow[] } | null> {
  const supabase = createAdminSupabaseClient();
  const { data: audit } = await supabase
    .from("site_audits")
    .select("id, start_url")
    .eq("scramble_user_id", clientId)
    .eq("status", "done")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!audit) return null;
  const { data: rows } = await supabase
    .from("site_audit_pages")
    .select("url, status, title, meta_description, images_no_alt")
    .eq("audit_id", audit.id)
    .eq("status", 200);
  return { startUrl: audit.start_url, rows: rows ?? [] };
}

export interface Read {
  title: string | null;
  description: string | null;
  h1: string[];
  headings: string[];
  text: string;
  images: { src: string; nearby: string }[];
}

export async function readPage(url: string): Promise<Read | null> {
  const res = await auditFetch(url, { timeoutMs: 8000 });
  if (res.status !== 200 || !res.body || !/html/i.test(res.contentType)) return null;
  const $ = cheerio.load(res.body);
  const clean = (t: string) => t.replace(/\s+/g, " ").trim();
  const title = clean($("head > title").first().text()) || null;
  const description = clean($("meta").filter((_, el) => ($(el).attr("name") || "").toLowerCase() === "description").first().attr("content") || "") || null;
  const h1 = $("h1").map((_, el) => clean($(el).text())).get().filter(Boolean).slice(0, 3);
  const headings = $("h2, h3").map((_, el) => clean($(el).text())).get().filter(Boolean).slice(0, 10);

  const images: Read["images"] = [];
  $("img").each((_, el) => {
    if ($(el).attr("alt") !== undefined) return;
    const src = $(el).attr("src") || $(el).attr("data-src");
    if (!src) return;
    try {
      const abs = new URL(src, res.url).toString();
      if (!/\.(jpe?g|png|gif|webp)(\?|$)/i.test(new URL(abs).pathname + new URL(abs).search)) return;
      images.push({ src: abs, nearby: clean($(el).closest("section, article, div").first().text()).slice(0, 200) });
    } catch {
      // ignore malformed image addresses
    }
  });

  $("script, style, noscript, template, nav, header, footer").remove();
  const text = clean($("body").text()).slice(0, 1500);
  return { title, description, h1, headings, text, images };
}

/** Compares page addresses loosely: no protocol, www, trailing slash or index.html */
const pageKey = (url: string) => {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/index\.html?$/i, "/").replace(/\/$/, "")).toLowerCase();
  } catch {
    return url.toLowerCase();
  }
};

function pickPages(rows: AuditRow[], problem: (r: AuditRow, dupes: Set<string>) => string | null, dupeKey: (r: AuditRow) => string | null) {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = dupeKey(r)?.toLowerCase();
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const dupes = new Set([...counts].filter(([, n]) => n > 1).map(([k]) => k));
  const out: { row: AuditRow; problem: string }[] = [];
  for (const r of rows) {
    const p = problem(r, dupes);
    if (p) out.push({ row: r, problem: p });
  }
  // Missing first, then duplicates, then length problems
  const rank = (p: string) => (p.startsWith("missing") ? 0 : p.startsWith("duplicate") ? 1 : p.startsWith("not targeting") ? 2 : 3);
  return out.sort((a, b) => rank(a.problem) - rank(b.problem)).slice(0, MAX_ITEMS);
}

export async function buildInput(task: TaskType, clientId: string): Promise<TaskInput | { error: string }> {
  if (await isClientPaused(clientId)) return { error: PAUSED_MESSAGE };
  const audit = await latestAudit(clientId);
  if (!audit) return { error: "Run a website audit for this client first (Audit tab). The agent works from its results." };
  const client = await clientFacts(clientId, audit.startUrl);

  if (task === "meta_titles") {
    const { byPage, otherKeywords } = await keywordTargets(clientId, audit.startUrl);
    const picked = pickPages(
      audit.rows,
      (r, dupes) => {
        if (!r.title) return "missing title";
        if (dupes.has(r.title.toLowerCase())) return "duplicate title";
        const targets = byPage.get(pageKey(r.url));
        if (targets?.length && !r.title.toLowerCase().includes(targets[0].keyword)) return `not targeting the approved search "${targets[0].keyword}"`;
        if (r.title.length > 60) return "title too long";
        if (r.title.length < 20) return "title too short";
        return null;
      },
      (r) => r.title
    );
    if (picked.length === 0) return { error: "No page titles need work in the latest audit, and every page with an approved search already uses it in its title." };
    const pages = (await facts(picked)).map((p) => ({ ...p, targetKeywords: byPage.get(pageKey(p.url)) }));
    return { client, pages, ...(otherKeywords.length ? { otherKeywords: otherKeywords.slice(0, 15) } : {}) };
  }

  if (task === "meta_descriptions") {
    const { byPage, otherKeywords } = await keywordTargets(clientId, audit.startUrl);
    const picked = pickPages(
      audit.rows,
      (r, dupes) => {
        if (!r.meta_description) return "missing description";
        if (dupes.has(r.meta_description.toLowerCase())) return "duplicate description";
        const targets = byPage.get(pageKey(r.url));
        if (targets?.length && !r.meta_description.toLowerCase().includes(targets[0].keyword)) return `doesn't mention the approved search "${targets[0].keyword}"`;
        if (r.meta_description.length > 160) return "description too long";
        if (r.meta_description.length < 70) return "description too short";
        return null;
      },
      (r) => r.meta_description
    );
    if (picked.length === 0) return { error: "No meta descriptions need work in the latest audit, and every page with an approved search already mentions it in its description." };
    const pages = (await facts(picked)).map((p) => ({ ...p, targetKeywords: byPage.get(pageKey(p.url)) }));
    return { client, pages, ...(otherKeywords.length ? { otherKeywords: otherKeywords.slice(0, 15) } : {}) };
  }

  // alt_text
  const withImages = audit.rows.filter((r) => (r.images_no_alt ?? 0) > 0).slice(0, 4);
  if (withImages.length === 0) return { error: "No images without alt text were found in the latest audit." };
  const images: ImageFacts[] = [];
  for (const r of withImages) {
    const read = await readPage(r.url);
    for (const img of read?.images ?? []) {
      if (images.length < MAX_ITEMS) images.push({ pageUrl: r.url, imageUrl: img.src, nearbyText: img.nearby });
    }
  }
  if (images.length === 0) return { error: "The images without alt text couldn't be read (they may not be jpeg, png, gif or webp)." };
  return { client, images };
}

/** The team's approved searches, grouped by the page they should be targeted by (main one first) */
async function keywordTargets(clientId: string, startUrl: string): Promise<{ byPage: Map<string, TargetKeyword[]>; otherKeywords: TargetKeyword[] }> {
  const approved = await approvedKeywordsForAgent(clientId);
  const byPage = new Map<string, TargetKeyword[]>();
  const otherKeywords: TargetKeyword[] = [];
  for (const k of approved) {
    const target = { keyword: k.keyword, monthlySearches: k.monthlySearches };
    if (!k.targetPage) {
      otherKeywords.push(target);
      continue;
    }
    let key: string;
    try {
      key = pageKey(new URL(k.targetPage, startUrl).toString());
    } catch {
      otherKeywords.push(target);
      continue;
    }
    byPage.set(key, [...(byPage.get(key) ?? []), target]);
  }
  for (const list of byPage.values()) list.sort((a, b) => (b.monthlySearches ?? 0) - (a.monthlySearches ?? 0));
  return { byPage, otherKeywords };
}

async function facts(picked: { row: AuditRow; problem: string }[]): Promise<PageFacts[]> {
  const out: PageFacts[] = [];
  for (const { row, problem } of picked) {
    const read = await readPage(row.url);
    out.push({
      url: row.url,
      currentTitle: row.title,
      currentDescription: row.meta_description,
      h1: read?.h1 ?? [],
      headings: read?.headings ?? [],
      text: read?.text ?? "",
      problem,
    });
  }
  return out;
}

// ─── Prompts and answer shapes ──────────────────────────────────────────────

export const SYSTEM_PROMPT = `You are the SEO writer for Scramble Marketing, a UK digital marketing agency. You write on-page SEO text for a client's website. A person at Scramble reviews everything you write before it is used, so be useful and honest.

Rules:
- Write in British English, in a natural, helpful voice. Never stuff keywords.
- Use only facts that appear in the page content or the client brief. Do not invent services, prices, awards, years of experience or locations. If the page does not give you enough to write something good, say so with confidence "low" and explain what is missing.
- Make each piece specific to its page. No two pages should get the same text.
- Match the search intent of the page: what would someone searching for this want to find?
- Where it fits naturally, include the main service or topic of the page and, for a local business, the place.`;

const confidence = { type: "string", enum: ["high", "medium", "low"] } as const;

export const OUTPUT_SCHEMAS: Record<TaskType, Record<string, unknown>> = {
  meta_titles: {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "proposed_title", "reasoning", "confidence"],
          properties: {
            url: { type: "string" },
            proposed_title: { type: "string" },
            reasoning: { type: "string" },
            confidence,
          },
        },
      },
    },
  },
  meta_descriptions: {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "proposed_description", "reasoning", "confidence"],
          properties: {
            url: { type: "string" },
            proposed_description: { type: "string" },
            reasoning: { type: "string" },
            confidence,
          },
        },
      },
    },
  },
  alt_text: {
    type: "object",
    additionalProperties: false,
    required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["image_url", "proposed_alt", "confidence"],
          properties: {
            image_url: { type: "string" },
            proposed_alt: { type: "string" },
            confidence,
          },
        },
      },
    },
  },
};

const clientBlock = (c: ClientFacts) =>
  [
    `Business: ${c.businessName || "(not given)"}`,
    `Website: ${c.website}`,
    c.description && `What they do: ${c.description}`,
    c.audience && `Ideal customer: ${c.audience}`,
    c.keyServices && `Priority services: ${c.keyServices}`,
    c.serviceArea && `Service area: ${c.serviceArea}`,
    c.goals && `Goals: ${c.goals}`,
  ]
    .filter(Boolean)
    .join("\n");

const volume = (k: TargetKeyword) => (k.monthlySearches === null ? "UK volume unknown" : `about ${k.monthlySearches.toLocaleString("en-GB")} UK searches a month`);
const keywordLine = (p: PageFacts) =>
  p.targetKeywords?.length ? `\nTarget searches approved by the team (main one first): ${p.targetKeywords.map((k) => `"${k.keyword}" (${volume(k)})`).join("; ")}` : "";

const pagesBlock = (pages: PageFacts[]) =>
  pages
    .map(
      (p, i) =>
        `Page ${i + 1}: ${p.url}\nProblem: ${p.problem}${keywordLine(p)}\nCurrent title: ${p.currentTitle ?? "(none)"}\nCurrent description: ${p.currentDescription ?? "(none)"}\nMain heading: ${p.h1.join(" | ") || "(none)"}\nSub-headings: ${p.headings.join(" | ") || "(none)"}\nPage text (start): ${p.text || "(could not be read)"}`
    )
    .join("\n\n");

export type ContentBlock = { type: "text"; text: string } | { type: "image"; source: { type: "url"; url: string } };

export function buildMessage(task: TaskType, input: TaskInput): ContentBlock[] {
  const client = `About the client\n${clientBlock(input.client)}`;
  if (task === "meta_titles") {
    return [{
      type: "text",
      text: `${client}\n\nWrite a better page title for each page below. Titles should be 30 to 60 characters, put the most important words first, and be different on every page. End with the business name only if it fits within 60 characters.\n\nSome pages list target searches the team has approved. For those, use the main target search, worded naturally, as close to the start of the title as reads well. Use at most one target search per title and never repeat words to fit more in. If the page's content doesn't really cover that search, don't force it: write the best honest title, set confidence to "low" and say in the reasoning that the page may need content for that search. In your reasoning, say which target search the title uses.${input.otherKeywords?.length ? `\n\nOther searches the team has approved for this site (no page chosen yet). Use one only where it clearly fits a page: ${input.otherKeywords.map((k) => `"${k.keyword}" (${volume(k)})`).join("; ")}` : ""}\n\nReturn one item per page, using its exact URL.\n\n${pagesBlock(input.pages ?? [])}`,
    }];
  }
  if (task === "meta_descriptions") {
    return [{
      type: "text",
      text: `${client}\n\nWrite a meta description for each page below: 120 to 155 characters, written to make someone want to click, with a gentle call to action where it fits, and different on every page.\n\nSome pages list target searches the team has approved. For those, include the main target search once, worded naturally, ideally in the first half: Google shows the words that match a search in bold, which helps people choose the result. You may work in a second target search only if it reads naturally; never list searches or repeat words. If the page's content doesn't really cover that search, don't force it: write the best honest description, set confidence to "low" and say in the reasoning that the page may need content for that search. In your reasoning, say which target search the description uses.${input.otherKeywords?.length ? `\n\nOther searches the team has approved for this site (no page chosen yet). Use one only where it clearly fits a page: ${input.otherKeywords.map((k) => `"${k.keyword}" (${volume(k)})`).join("; ")}` : ""}\n\nReturn one item per page, using its exact URL.\n\n${pagesBlock(input.pages ?? [])}`,
    }];
  }
  const blocks: ContentBlock[] = [{
    type: "text",
    text: `${client}\n\nWrite alt text for each image that follows. Alt text should describe what the image actually shows in 5 to 15 words, for a person who can't see it, and mention the business context only if the image makes it relevant. Do not start with "image of" or "picture of". Each image is preceded by its address and the text near it. Return one item per image, using its exact address.`,
  }];
  for (const img of input.images ?? []) {
    blocks.push({ type: "text", text: `Image address: ${img.imageUrl}\nFound on: ${img.pageUrl}\nText nearby: ${img.nearbyText || "(none)"}` });
    blocks.push({ type: "image", source: { type: "url", url: img.imageUrl } });
  }
  return blocks;
}
