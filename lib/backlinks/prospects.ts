/**
 * Server-only: the backlink agent. Two jobs, both reviewed by the team before
 * anything leaves the building:
 *
 * 1. Research: searches the public web for sites a UK local business could
 *    realistically earn a link from, and records each as a 'suggested' prospect.
 * 2. Draft: writes a short pitch for one approved prospect. It goes into the
 *    outreach log as a draft; the team edits and approves it before it's sent.
 *
 * Boundary: Claude is given only the client's public business details, the
 * team's written brief, and lists of domains we already know. Never Search
 * Console, Analytics or Ads data. Contacts must be business details published on
 * the prospect's own site; the agent is told never to guess email addresses.
 */

import Anthropic from "@anthropic-ai/sdk";
import { createAdminSupabaseClient } from "../supabase";
import { logActivity, short } from "../activity";
import { callJson } from "../agent/call";
import { recordUsage } from "../agent/ledger";
import { AgentModel, costUsd } from "../agent/models";
import { MONTHLY_BUDGET_USD, agentConfigured, spentThisMonth } from "../agent/run";
import { auditFetch } from "../site-audit/fetch";
import { clientHosts } from "./check";
import { PROSPECT_KINDS, QUALITY, domainOf } from "./record";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

const RESEARCH_MODEL: AgentModel = "claude-sonnet-5-5";
const DRAFT_MODEL: AgentModel = "claude-opus-5-5";
const SEARCH_COST_USD = 0.01;
/** A research run still 'running' after this long has stopped */
export const RESEARCH_STALE_MS = 6 * 60 * 1000;

type Supabase = ReturnType<typeof createAdminSupabaseClient>;

interface ClientContext {
  name: string;
  details: Record<string, string>;
  detailsApproved: boolean;
  brief: string;
  town: string;
  ownHosts: string[];
  knownDomains: string[];
}

async function loadContext(supabase: Supabase, clientId: string): Promise<ClientContext | null> {
  const [{ data: client }, { data: profile }, { data: ws }, { data: prospects }, { data: links }, { data: outreach }] = await Promise.all([
    supabase.from("scramble_users").select("company_name, website_domain, site_url").eq("id", clientId).maybeSingle(),
    supabase.from("client_listing_profiles").select("details, approved_at").eq("scramble_user_id", clientId).maybeSingle(),
    supabase.from("client_workspace").select("brief").eq("scramble_user_id", clientId).maybeSingle(),
    supabase.from("client_prospects").select("site_domain").eq("scramble_user_id", clientId),
    supabase.from("client_backlinks").select("source_domain").eq("scramble_user_id", clientId),
    supabase.from("client_outreach").select("site_domain").eq("scramble_user_id", clientId),
  ]);
  if (!client) return null;
  const details = ((profile?.details ?? {}) as Record<string, string>) || {};
  const b = (ws?.brief ?? {}) as Record<string, unknown>;
  const brief = ["description", "targetAudience", "serviceArea", "keyServices", "businessGoals"]
    .map((k) => (typeof b[k] === "string" && b[k] ? `${k}: ${String(b[k]).slice(0, 600)}` : ""))
    .filter(Boolean)
    .join("\n");
  const ownHosts = clientHosts([client.website_domain, client.site_url, details.website]);
  const knownDomains = [
    ...new Set([...(prospects ?? []).map((p) => p.site_domain), ...(links ?? []).map((l) => l.source_domain), ...(outreach ?? []).map((o) => o.site_domain)]),
  ];
  return {
    name: (details.name || client.company_name || "").trim(),
    details,
    detailsApproved: !!profile?.approved_at,
    brief,
    town: details.town || "",
    ownHosts,
    knownDomains,
  };
}

const detailsText = (c: ClientContext) =>
  [
    `Business: ${c.name}`,
    ...["website", "town", "serviceArea", "categories", "shortDescription", "longDescription"].map((k) => (c.details[k] ? `${k}: ${c.details[k]}` : "")),
    c.brief ? `Brief from the team:\n${c.brief}` : "",
  ]
    .filter(Boolean)
    .join("\n");

async function budgetError(): Promise<string | null> {
  if (!agentConfigured()) return "The agent isn't set up (no Anthropic key).";
  if ((await spentThisMonth()) >= MONTHLY_BUDGET_USD) return `This month's agent budget ($${MONTHLY_BUDGET_USD}) is used up.`;
  return null;
}

/* ----------------------------------------------------------------- research */

const SAVE_TOOL = {
  name: "save_prospects",
  description: "Save the final list of link prospects. Call this exactly once, at the end, after researching.",
  strict: true,
  input_schema: {
    type: "object" as const,
    properties: {
      prospects: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "The site or organisation's name" },
            site_url: { type: "string", description: "The most relevant page on the site, e.g. the article, the members page or the home page" },
            kind: { type: "string", enum: Object.keys(PROSPECT_KINDS) },
            reason: { type: "string", description: "Why this site is relevant to the client and why a link is realistic (under 200 characters)" },
            angle: { type: "string", description: "What the client could offer or ask for (under 200 characters)" },
            quality: { type: "string", enum: Object.keys(QUALITY) },
            contact: { type: "string", description: "A business contact published on the site (e.g. editor@..., a contact form), or empty if none was found" },
            contact_url: { type: "string", description: "The page where that contact is published, or empty" },
          },
          required: ["name", "site_url", "kind", "reason", "angle", "quality", "contact", "contact_url"],
          additionalProperties: false,
        },
      },
    },
    required: ["prospects"],
    additionalProperties: false,
  },
};

const RESEARCH_SYSTEM = `You find realistic backlink opportunities for a small UK business, for a marketing agency's link-building team.
Use web search (and web fetch to read pages) to find real websites where this business could earn a genuine, relevant link. Good kinds:
- local news sites and community magazines covering the business's area
- local "best of" guides and round-ups for its trade and town
- chambers of commerce, trade associations and accreditation schemes it could join
- suppliers, manufacturers and partners with stockist, partner or customer pages
- local charities, clubs and events it could sponsor or support
- relevant industry and trade sites, and good local or trade blogs
Rules:
- Quality over quantity. Only real, active, relevant UK sites. No link farms, paid guest-post marketplaces, private blog networks, generic web directories or spammy "write for us" sites.
- Never include the business's own site, or any domain in the "already known" list.
- quality: high = respected, relevant and clearly maintained; medium = relevant but smaller; low = only include if unusually relevant.
- Contacts: only business contact details published on the prospect's own site (a published email address such as editor@ or info@, or a contact form page). Never guess or construct email addresses, and never use personal social media profiles. Leave contact empty if you didn't find one.
- Aim for 10 to 15 prospects. Fewer good ones beat many weak ones.
- Finish by calling save_prospects once with the whole list.`;

interface RawProspect {
  name: string;
  site_url: string;
  kind: string;
  reason: string;
  angle: string;
  quality: string;
  contact: string;
  contact_url: string;
}

export async function startResearch(clientId: string, by: string): Promise<{ runId: string; work: Promise<void> } | { error: string }> {
  if (await isClientPaused(clientId)) return { error: PAUSED_MESSAGE };
  const blocked = await budgetError();
  if (blocked) return { error: blocked };
  const supabase = createAdminSupabaseClient();
  const ctx = await loadContext(supabase, clientId);
  if (!ctx) return { error: "Client not found" };
  if (!ctx.name || (!ctx.brief && !ctx.details.categories && !ctx.details.longDescription)) {
    return { error: "Save the business details (or write the brief) first, so the agent knows what the business does." };
  }

  const { data: running } = await supabase
    .from("backlink_agent_runs")
    .select("id, created_at")
    .eq("scramble_user_id", clientId)
    .eq("kind", "research")
    .eq("status", "running")
    .gte("created_at", new Date(Date.now() - RESEARCH_STALE_MS).toISOString())
    .limit(1);
  if (running?.length) return { error: "The agent is already researching for this client." };

  const { data: run, error } = await supabase
    .from("backlink_agent_runs")
    .insert({ scramble_user_id: clientId, kind: "research", model: RESEARCH_MODEL, run_by: by })
    .select("id")
    .single();
  if (error || !run) return { error: "Couldn't start the research" };

  return { runId: run.id, work: research(supabase, clientId, run.id, ctx, by) };
}

async function research(supabase: Supabase, clientId: string, runId: string, ctx: ClientContext, by: string): Promise<void> {
  let inputTokens = 0;
  let outputTokens = 0;
  let searches = 0;
  const finish = (patch: Record<string, unknown>) =>
    supabase
      .from("backlink_agent_runs")
      .update({ ...patch, searches, cost_usd: costUsd(RESEARCH_MODEL, inputTokens, outputTokens) + searches * SEARCH_COST_USD, finished_at: new Date().toISOString() })
      .eq("id", runId);

  try {
    const client = new Anthropic({ timeout: 240_000, maxRetries: 1 });
    const prompt = `${detailsText(ctx)}\n\nAlready known (don't include): ${[...ctx.ownHosts, ...ctx.knownDomains].join(", ") || "none"}\n\nFind link prospects for this business${ctx.town ? ` around ${ctx.town}` : ""}.`;
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
    let saved: RawProspect[] | null = null;

    for (let turn = 0; turn < 4 && !saved; turn++) {
      const response = await client.messages
        .stream({
          model: RESEARCH_MODEL,
          max_tokens: 16000,
          system: RESEARCH_SYSTEM,
          thinking: { type: "adaptive" },
          output_config: { effort: "medium" },
          tools: [
            {
              type: "web_search_20260209",
              name: "web_search",
              max_uses: 15,
              user_location: { type: "approximate", country: "GB", ...(ctx.town ? { city: ctx.town } : {}) },
              ...(ctx.ownHosts.length ? { blocked_domains: ctx.ownHosts } : {}),
            },
            { type: "web_fetch_20260209", name: "web_fetch", max_uses: 10, max_content_tokens: 6000 },
            SAVE_TOOL,
          ],
          messages,
        })
        .finalMessage();

      inputTokens += response.usage.input_tokens;
      outputTokens += response.usage.output_tokens;
      searches += response.usage.server_tool_use?.web_search_requests ?? 0;
      await recordUsage({
        source: "backlink_research",
        model: RESEARCH_MODEL,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        extraUsd: (response.usage.server_tool_use?.web_search_requests ?? 0) * SEARCH_COST_USD,
        ref: runId,
      });
      if (response.stop_reason === "refusal") throw new Error("Claude declined this request.");

      const call = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "save_prospects");
      if (call) {
        saved = ((call.input as { prospects?: RawProspect[] }).prospects ?? []) as RawProspect[];
        break;
      }
      // The server paused a long search turn, or the agent stopped without saving: carry on
      messages.push({ role: "assistant", content: response.content });
      if (response.stop_reason !== "pause_turn") {
        messages.push({ role: "user", content: "Now call save_prospects with the prospects you found." });
      }
    }
    if (!saved) throw new Error("The agent didn't return a list. Try again.");

    const rows = await cleanProspects(saved, ctx);
    if (rows.length) {
      await supabase
        .from("client_prospects")
        .upsert(
          rows.map((r) => ({ ...r, scramble_user_id: clientId, source: "agent", created_by: by })),
          { onConflict: "scramble_user_id,site_domain", ignoreDuplicates: true }
        );
    }
    await finish({ status: "done", result_count: rows.length });
    await logActivity(
      supabase,
      clientId,
      "backlinks",
      rows.length
        ? `Agent found ${rows.length} new link prospect${rows.length === 1 ? "" : "s"} to review: ${rows.slice(0, 4).map((r) => r.site_domain).join(", ")}${rows.length > 4 ? "…" : ""}`
        : "Agent researched link prospects but found no new ones",
      by
    );
  } catch (err) {
    console.error("[backlink research]", err);
    const message =
      err instanceof Anthropic.APIError ? `Anthropic error ${err.status}: ${err.message}` : err instanceof Error ? err.message : "The research failed";
    await finish({ status: "failed", error: message.slice(0, 500) });
    await logActivity(supabase, clientId, "backlinks", `Link prospect research failed: ${short(message, 200)}`, by);
  }
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** Drops anything malformed, known already, or whose page doesn't load */
async function cleanProspects(raw: RawProspect[], ctx: ClientContext) {
  const skip = new Set([...ctx.ownHosts, ...ctx.knownDomains]);
  const seen = new Set<string>();
  const candidates: {
    site_url: string;
    site_domain: string;
    name: string;
    kind: string;
    reason: string;
    angle: string | null;
    quality: string;
    contact: string | null;
    contact_url: string | null;
  }[] = [];
  for (const p of raw.slice(0, 25)) {
    const url = clip(p.site_url, 500);
    if (!/^https?:\/\//i.test(url)) continue;
    const domain = domainOf(url);
    if (!domain || skip.has(domain) || seen.has(domain) || ctx.ownHosts.some((h) => domain.endsWith(`.${h}`))) continue;
    if (!(p.kind in PROSPECT_KINDS) || !(p.quality in QUALITY)) continue;
    seen.add(domain);
    const contactUrl = clip(p.contact_url, 500);
    candidates.push({
      site_url: url,
      site_domain: domain,
      name: clip(p.name, 150) || domain,
      kind: p.kind,
      reason: clip(p.reason, 300) || "Relevant site",
      angle: clip(p.angle, 300) || null,
      quality: p.quality,
      contact: clip(p.contact, 200) || null,
      contact_url: /^https?:\/\//i.test(contactUrl) ? contactUrl : null,
    });
  }

  // Check each page actually exists (the agent can be wrong about addresses)
  const ok: typeof candidates = [];
  let i = 0;
  const worker = async () => {
    while (i < candidates.length) {
      const c = candidates[i++];
      const res = await auditFetch(c.site_url, { timeoutMs: 8_000, readBody: false });
      // 403/429 often just means the site blocks bots, so keep those
      if ((res.status >= 200 && res.status < 400) || res.status === 403 || res.status === 429) ok.push(c);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return ok;
}

/* -------------------------------------------------------------------- draft */

const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string" },
    body: { type: "string" },
  },
  required: ["subject", "body"],
  additionalProperties: false,
};

const DRAFT_SYSTEM = `You write outreach emails for a UK marketing agency (Scramble Marketing) on behalf of a small local business client.
The email will be checked and edited by the agency team before it is sent. Write it so they rarely need to change anything.
Rules:
- Short: under 150 words in the body. Plain, friendly, British English. No hype, no buzzwords, no emoji.
- Be honest: say the sender is from Scramble Marketing, writing on behalf of the business. Never pretend to be the business owner or a customer.
- Specific to this site: show you know what they publish or do, in one line. Then one clear, useful offer or ask that fits the suggested angle (e.g. an expert comment, a local story, joining as a member, a supplier listing, sponsoring an event).
- Never offer or imply payment for a link, never ask for a "dofollow" link, never invent facts, awards, reviews or numbers about the business. Only use the details given.
- No fake familiarity ("I've been a long-time reader"), no flattery stacks, no pressure.
- End with the sender's first name, "Scramble Marketing", and then this exact line on its own: "If you'd rather not hear from us again, just reply and let me know."
- Subject: under 60 characters, specific, not clickbait.
- Use the contact's name only if it's given. Otherwise start with "Hello,".`;

export async function draftPitch(clientId: string, prospectId: string, by: string): Promise<{ ok: true } | { error: string }> {
  if (await isClientPaused(clientId)) return { error: PAUSED_MESSAGE };
  const blocked = await budgetError();
  if (blocked) return { error: blocked };
  const supabase = createAdminSupabaseClient();
  const [ctx, { data: prospect }] = await Promise.all([
    loadContext(supabase, clientId),
    supabase.from("client_prospects").select("*").eq("id", prospectId).eq("scramble_user_id", clientId).maybeSingle(),
  ]);
  if (!ctx || !prospect) return { error: "Prospect not found" };
  if (prospect.status !== "approved") return { error: "Approve the prospect first" };
  if (!ctx.detailsApproved) return { error: "Approve the business details first: the pitch is written from them." };

  const { data: run } = await supabase
    .from("backlink_agent_runs")
    .insert({ scramble_user_id: clientId, kind: "draft", model: DRAFT_MODEL, run_by: by })
    .select("id")
    .single();

  try {
    const { data, inputTokens, outputTokens } = await callJson<{ subject: string; body: string }>({ source: "outreach_draft",
      model: DRAFT_MODEL,
      system: DRAFT_SYSTEM,
      schema: DRAFT_SCHEMA,
      maxTokens: 2000,
      prompt: [
        `Sender: ${by}, Scramble Marketing`,
        `\nThe client:\n${detailsText(ctx)}`,
        `\nThe site we're writing to:\nName: ${prospect.name}\nAddress: ${prospect.site_url}\nType: ${PROSPECT_KINDS[prospect.kind as keyof typeof PROSPECT_KINDS] ?? prospect.kind}\nWhy it's relevant: ${prospect.reason}\nSuggested angle: ${prospect.angle ?? "(none)"}\nContact: ${prospect.contact ?? "(none found)"}`,
      ].join("\n"),
    });
    const subject = clip(data.subject, 150);
    const body = clip(data.body, 3000);
    if (!subject || !body) throw new Error("The agent returned an empty draft. Try again.");

    const { error } = await supabase.from("client_outreach").insert({
      scramble_user_id: clientId,
      prospect_id: prospect.id,
      site_url: prospect.contact_url || prospect.site_url,
      site_domain: prospect.site_domain,
      contact: prospect.contact,
      channel: prospect.contact && prospect.contact.includes("@") ? "email" : "form",
      pitch: prospect.angle,
      subject,
      body,
      status: "drafted",
      created_by: by,
      updated_by: by,
    });
    if (error) throw new Error("Couldn't save the draft");
    await supabase.from("client_prospects").update({ status: "drafted" }).eq("id", prospect.id);
    await logActivity(supabase, clientId, "backlinks", `Agent drafted a pitch to ${prospect.site_domain} ("${short(subject, 60)}"), waiting for approval`, by);
    if (run) {
      await supabase
        .from("backlink_agent_runs")
        .update({ status: "done", result_count: 1, cost_usd: costUsd(DRAFT_MODEL, inputTokens, outputTokens), finished_at: new Date().toISOString() })
        .eq("id", run.id);
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The agent couldn't write the pitch just now.";
    if (run) await supabase.from("backlink_agent_runs").update({ status: "failed", error: message.slice(0, 500), finished_at: new Date().toISOString() }).eq("id", run.id);
    return { error: message };
  }
}
