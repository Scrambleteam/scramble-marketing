/**
 * Server-only: checks what happened to the pull requests the agent opened for
 * a client: merged, closed, and, once merged, whether the change is really
 * showing on the live page.
 */

import * as cheerio from "cheerio";
import { createAdminSupabaseClient } from "../supabase";
import { auditFetch } from "../site-audit/fetch";
import { getPullRequest, parseRepo } from "../github";

export interface VerifySummary {
  checked: number;
  merged: number;
  verified: number;
  notLive: number;
  closed: number;
}

export async function verifySiteChanges(clientId: string): Promise<VerifySummary | { error: string }> {
  const supabase = createAdminSupabaseClient();
  const { data: conn } = await supabase.from("site_connections").select("github_repo").eq("scramble_user_id", clientId).maybeSingle();
  const repo = parseRepo(conn?.github_repo);
  if (!repo) return { error: "No GitHub repository is set for this client." };

  const { data: changes } = await supabase
    .from("site_changes")
    .select("id, task_type, page_url, after_text, pr_number, status")
    .eq("scramble_user_id", clientId)
    .in("status", ["pr_open", "merged", "not_live"]);

  const summary: VerifySummary = { checked: 0, merged: 0, verified: 0, notLive: 0, closed: 0 };
  const prState = new Map<number, Awaited<ReturnType<typeof getPullRequest>>>();
  const livePages = new Map<string, cheerio.CheerioAPI | null>();

  for (const c of changes ?? []) {
    summary.checked++;
    if (!prState.has(c.pr_number)) prState.set(c.pr_number, await getPullRequest(repo, c.pr_number));
    const pr = prState.get(c.pr_number)!;

    if (!pr.merged) {
      if (pr.state === "closed") {
        await supabase.from("site_changes").update({ status: "closed", status_detail: "Closed without merging" }).eq("id", c.id);
        summary.closed++;
      }
      continue;
    }
    summary.merged++;

    if (!livePages.has(c.page_url)) {
      const res = await auditFetch(c.page_url, { timeoutMs: 10_000 });
      livePages.set(c.page_url, res.status === 200 && res.body ? cheerio.load(res.body) : null);
    }
    const $ = livePages.get(c.page_url);
    let live = false;
    if ($) {
      if (c.task_type === "meta_titles") live = $("head > title").first().text().replace(/\s+/g, " ").trim() === c.after_text.replace(/\s+/g, " ").trim();
      else if (c.task_type === "meta_descriptions") {
        live = ($("meta").filter((_, el) => ($(el).attr("name") || "").toLowerCase() === "description").first().attr("content") || "").trim() === c.after_text.trim();
      } else live = $("img").filter((_, el) => ($(el).attr("alt") || "").trim() === c.after_text.trim()).length > 0;
    }
    if (live) {
      await supabase.from("site_changes").update({ status: "verified", status_detail: "Live on the site", merged_at: pr.mergedAt, verified_at: new Date().toISOString() }).eq("id", c.id);
      summary.verified++;
    } else {
      await supabase.from("site_changes").update({ status: "not_live", status_detail: "Merged, but the live page doesn't show it yet (the site may still be deploying)", merged_at: pr.mergedAt }).eq("id", c.id);
      summary.notLive++;
    }
  }
  return summary;
}
