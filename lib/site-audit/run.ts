/**
 * Server-only: runs a website audit for one client and saves the result.
 * Findings are also posted to the worker inbox as 'technical' suggestions
 * (one per issue type), and issues that have gone away since last time are
 * marked done ("verified fixed"). Nothing is shown to the client.
 */

import { createAdminSupabaseClient } from "../supabase";
import { crawlSite } from "./crawl";
import { Finding, buildFindings, summarise } from "./checks";
import { logActivity } from "../activity";
import { isClientPaused, PAUSED_MESSAGE } from "@/lib/client-accounts";

export interface AuditRunResult {
  auditId: string;
  startUrl: string;
  summary: ReturnType<typeof summarise>;
  findings: Finding[];
  inbox: { posted: number; verifiedFixed: number };
}

/** Works out the address to audit from what we hold for the client */
export function auditStartUrl(client: { website_domain: string | null; site_url: string | null }, override?: string): string | null {
  const raw = (override || client.website_domain || (client.site_url?.startsWith("sc-domain:") ? client.site_url.slice(10) : client.site_url) || "").trim();
  if (!raw) return null;
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).toString();
  } catch {
    return null;
  }
}

export async function runSiteAudit(clientId: string, by: string, urlOverride?: string): Promise<AuditRunResult | { error: string; status: number }> {
  if (await isClientPaused(clientId)) return { error: PAUSED_MESSAGE, status: 423 };
  const supabase = createAdminSupabaseClient();
  const { data: client } = await supabase.from("scramble_users").select("website_domain, site_url").eq("id", clientId).single();
  if (!client) return { error: "Client not found", status: 404 };

  const startUrl = auditStartUrl(client, urlOverride);
  if (!startUrl) return { error: "This client has no website address yet. Enter one to audit.", status: 400 };

  const { data: audit, error: createError } = await supabase
    .from("site_audits")
    .insert({ scramble_user_id: clientId, start_url: startUrl, run_by: by })
    .select("id")
    .single();
  if (createError || !audit) {
    console.error("[site audit] create", createError);
    return { error: "Couldn't start the audit", status: 500 };
  }

  try {
    const crawl = await crawlSite(startUrl);
    if (crawl.pages.length === 0 || crawl.pages.every((p) => p.status === 0)) {
      throw new Error("The website didn't respond. Check the address and try again.");
    }
    const findings = buildFindings(crawl);
    const summary = summarise(findings, crawl);

    await supabase.from("site_audit_pages").insert(
      crawl.pages.map((p) => ({
        audit_id: audit.id,
        url: p.url,
        status: p.status,
        final_url: p.finalUrl,
        redirect_hops: p.redirectHops,
        response_ms: p.ms,
        title: p.title,
        meta_description: p.metaDescription,
        h1: p.h1,
        canonical: p.canonical,
        noindex: p.noindex,
        word_count: p.wordCount,
        images_total: p.imagesTotal,
        images_no_alt: p.imagesNoAlt,
      }))
    );

    await supabase
      .from("site_audits")
      .update({ status: "done", finished_at: new Date().toISOString(), pages_crawled: crawl.pages.length, truncated: crawl.truncated, summary, findings })
      .eq("id", audit.id);

    const inbox = await postToInbox(clientId, findings, crawl.truncated);
    const counts = [
      summary.critical && `${summary.critical} critical`,
      summary.important && `${summary.important} important`,
      summary.minor && `${summary.minor} minor`,
    ].filter(Boolean).join(", ");
    await logActivity(
      supabase,
      clientId,
      "audit",
      `Audited ${startUrl}: ${summary.pages_crawled} page${summary.pages_crawled === 1 ? "" : "s"} checked${crawl.truncated ? " (stopped early)" : ""}, ` +
        (findings.length ? `${findings.length} issue type${findings.length === 1 ? "" : "s"} found (${counts})` : "no issues found") +
        (inbox.verifiedFixed ? `. ${inbox.verifiedFixed} earlier issue${inbox.verifiedFixed === 1 ? "" : "s"} verified fixed` : ""),
      by
    );
    return { auditId: audit.id, startUrl, summary, findings, inbox };
  } catch (err) {
    const message = err instanceof Error ? err.message : "The audit failed";
    console.error("[site audit]", err);
    await supabase.from("site_audits").update({ status: "failed", finished_at: new Date().toISOString(), error: message }).eq("id", audit.id);
    await logActivity(supabase, clientId, "audit", `The audit of ${startUrl} failed: ${message}`, by);
    return { error: message, status: 502 };
  }
}

async function postToInbox(clientId: string, findings: Finding[], truncated: boolean) {
  const supabase = createAdminSupabaseClient();
  const now = new Date().toISOString();

  if (findings.length > 0) {
    // Status is left out on purpose: an issue the team already accepted or dismissed keeps its status
    await supabase.from("seo_suggestions").upsert(
      findings.map((f) => ({
        scramble_user_id: clientId,
        kind: "technical",
        dedupe_key: `audit:${f.type}`,
        subject: f.type,
        summary: f.label,
        recommendation: f.recommendation,
        evidence: {
          severity: f.severity,
          affected: f.count,
          examples: f.items.slice(0, 5).map((i) => i.url).join(" | "),
        },
        last_seen_at: now,
        updated_at: now,
      })),
      { onConflict: "scramble_user_id,dedupe_key" }
    );
  }

  // Issues flagged by an earlier audit that no longer show up are verified fixed.
  // If the crawl was cut short we can't be sure, so we don't close anything.
  let verifiedFixed = 0;
  if (!truncated) {
    const present = new Set(findings.map((f) => `audit:${f.type}`));
    const { data: open } = await supabase
      .from("seo_suggestions")
      .select("id, dedupe_key")
      .eq("scramble_user_id", clientId)
      .like("dedupe_key", "audit:%")
      .in("status", ["new", "accepted", "in_progress"]);
    const fixed = (open ?? []).filter((s) => !present.has(s.dedupe_key));
    if (fixed.length) {
      await supabase
        .from("seo_suggestions")
        .update({ status: "done", status_by: "Audit (verified fixed)", status_at: now, updated_at: now })
        .in("id", fixed.map((s) => s.id));
      verifiedFixed = fixed.length;
    }
  }
  return { posted: findings.length, verifiedFixed };
}
