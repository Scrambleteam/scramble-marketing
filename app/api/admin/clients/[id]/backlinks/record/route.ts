import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { CHANNELS, LINK_ORIGINS, MAX_FOLLOW_UPS, OUTREACH_STATUSES, QUALITY, domainOf } from "@/lib/backlinks/record";
import { checkClientLinks } from "@/lib/backlinks/check";
import { logActivity, short } from "@/lib/activity";

export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

const LINK_COLUMNS =
  "id, source_url, source_domain, origin, directory, outreach_id, quality, status, target_url, anchor_text, rel, first_live_at, lost_at, last_checked_at, check_result, note, added_by, created_at";
const OUTREACH_COLUMNS =
  "id, site_url, site_domain, contact, channel, pitch, status, follow_ups, sent_at, last_contact_at, note, created_by, created_at, updated_by, updated_at, prospect_id, subject, body, approved_by, approved_at";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);

/** A public web address, or an error message */
function pageUrl(v: unknown): { url: string; domain: string } | { error: string } {
  const raw = typeof v === "string" ? v.trim() : "";
  if (!/^https?:\/\//i.test(raw)) return { error: "The address must start with http:// or https://" };
  const url: string = raw.slice(0, 500);
  const domain = domainOf(url);
  if (!domain || !domain.includes(".")) return { error: "That isn't a web address" };
  return { url, domain };
}

/**
 * GET /api/admin/clients/[id]/backlinks/record
 * Admin only. INTERNAL. Every recorded backlink and outreach attempt for the client.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  const [{ data: links, error: linksError }, { data: outreach, error: outreachError }] = await Promise.all([
    supabase.from("client_backlinks").select(LINK_COLUMNS).eq("scramble_user_id", id).order("created_at", { ascending: false }),
    supabase.from("client_outreach").select(OUTREACH_COLUMNS).eq("scramble_user_id", id).order("created_at", { ascending: false }),
  ]);
  if (linksError || outreachError) return NextResponse.json({ error: "Couldn't load" }, { status: 500 });
  return NextResponse.json({ links: links ?? [], outreach: outreach ?? [] });
}

/**
 * POST /api/admin/clients/[id]/backlinks/record
 * Admin only. Body has `by` (team member) and one of these actions:
 *   add_link        { source_url, origin, quality?, note? }   records it and checks it straight away
 *   update_link     { link_id, quality?, note? }
 *   delete_link     { link_id }                                 for links added by mistake
 *   check           { link_id? }                                check one link, or all of the client's
 *   add_outreach    { site_url, contact?, channel, pitch?, note? }
 *   update_outreach { outreach_id, status?, contact?, note? }
 *   follow_up       { outreach_id }                             counts a follow-up (two at most)
 *   won_link        { outreach_id, source_url }                 marks it won and records the link
 *   edit_draft      { outreach_id, subject, body }              edit an agent draft (clears its approval)
 *   approve_draft   { outreach_id }                             approve a draft so it can be sent
 *
 * An agent draft can't be marked sent (or anything after) until it is approved.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });

  const supabase = createAdminSupabaseClient();
  const now = new Date().toISOString();
  const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

  const addLink = async (source: unknown, origin: string, extra: Record<string, unknown> = {}) => {
    const page = pageUrl(source);
    if ("error" in page) return bad(page.error);
    const { data, error } = await supabase
      .from("client_backlinks")
      .insert({ scramble_user_id: id, source_url: page.url, source_domain: page.domain, origin, added_by: input.by, ...extra })
      .select("id")
      .single();
    if (error) return error.code === "23505" ? bad("That page is already in the record") : bad("Couldn't save", 500);
    await logActivity(supabase, id, "backlinks", `Added a link from ${page.url} (${LINK_ORIGINS[origin as keyof typeof LINK_ORIGINS] ?? origin}) to the record`, input.by);
    await checkClientLinks(supabase, id, data.id);
    return NextResponse.json({ ok: true, id: data.id });
  };

  switch (input.action) {
    case "add_link": {
      if (!(input.origin in LINK_ORIGINS)) return bad("Choose where the link came from");
      if (input.quality && !(input.quality in QUALITY)) return bad("Unknown quality");
      return addLink(input.source_url, input.origin, { quality: input.quality || null, note: text(input.note, 500) });
    }

    case "update_link": {
      if (!UUID_RE.test(input.link_id ?? "")) return bad("Unknown link");
      const patch: Record<string, unknown> = {};
      if ("quality" in input) {
        if (input.quality && !(input.quality in QUALITY)) return bad("Unknown quality");
        patch.quality = input.quality || null;
      }
      if ("note" in input) patch.note = text(input.note, 500);
      const { data: link, error } = await supabase.from("client_backlinks").update(patch).eq("id", input.link_id).eq("scramble_user_id", id).select("source_url").maybeSingle();
      if (error) return bad("Couldn't save", 500);
      if (link) {
        const said = [
          "quality" in patch ? (patch.quality ? `quality ${QUALITY[patch.quality as keyof typeof QUALITY]}` : "quality cleared") : "",
          "note" in patch ? (patch.note ? `note: ${short(patch.note as string, 150)}` : "note cleared") : "",
        ].filter(Boolean);
        if (said.length) await logActivity(supabase, id, "backlinks", `Link from ${link.source_url}: ${said.join(", ")}`, input.by);
      }
      return NextResponse.json({ ok: true });
    }

    case "delete_link": {
      if (!UUID_RE.test(input.link_id ?? "")) return bad("Unknown link");
      const { data: gone, error } = await supabase.from("client_backlinks").delete().eq("id", input.link_id).eq("scramble_user_id", id).select("source_url");
      if (error) return bad("Couldn't delete", 500);
      if (gone?.[0]) await logActivity(supabase, id, "backlinks", `Removed the link from ${gone[0].source_url} from the record`, input.by);
      return NextResponse.json({ ok: true });
    }

    case "check": {
      if (input.link_id && !UUID_RE.test(input.link_id)) return bad("Unknown link");
      const results = await checkClientLinks(supabase, id, input.link_id || undefined);
      await logActivity(
        supabase,
        id,
        "backlinks",
        `Checked ${results.checked} link${results.checked === 1 ? "" : "s"} by hand: ${results.live} live, ${results.lost} lost` + (results.skipped ? `, ${results.skipped} left for next time` : ""),
        input.by
      );
      return NextResponse.json({ ok: true, ...results });
    }

    case "add_outreach": {
      const page = pageUrl(input.site_url);
      if ("error" in page) return bad(page.error);
      if (!(input.channel in CHANNELS)) return bad("Choose how you got in touch");
      const { error } = await supabase.from("client_outreach").insert({
        scramble_user_id: id,
        site_url: page.url,
        site_domain: page.domain,
        contact: text(input.contact, 200),
        channel: input.channel,
        pitch: text(input.pitch, 2000),
        note: text(input.note, 500),
        created_by: input.by,
        updated_by: input.by,
      });
      if (error) return bad("Couldn't save", 500);
      await logActivity(supabase, id, "backlinks", `Logged outreach to ${page.domain} by ${CHANNELS[input.channel as keyof typeof CHANNELS].toLowerCase()}`, input.by);
      return NextResponse.json({ ok: true });
    }

    case "edit_draft":
    case "approve_draft": {
      if (!UUID_RE.test(input.outreach_id ?? "")) return bad("Unknown outreach");
      const patch: Record<string, unknown> = { updated_by: input.by, updated_at: now };
      if (input.action === "edit_draft") {
        const subject = text(input.subject, 150);
        const body = text(input.body, 3000);
        if (!subject || !body) return bad("The draft needs a subject and a message");
        Object.assign(patch, { subject, body, approved_by: null, approved_at: null, status: "drafted" });
      } else {
        Object.assign(patch, { approved_by: input.by, approved_at: now, status: "approved" });
      }
      const { data, error } = await supabase
        .from("client_outreach")
        .update(patch)
        .eq("id", input.outreach_id)
        .eq("scramble_user_id", id)
        .not("body", "is", null)
        .in("status", ["drafted", "approved"])
        .select("id, site_domain");
      if (error) return bad("Couldn't save", 500);
      if (!data?.length) return bad("Only unsent drafts can be changed");
      await logActivity(
        supabase,
        id,
        "backlinks",
        input.action === "edit_draft" ? `Edited the pitch to ${data[0].site_domain} (it needs approving again)` : `Approved the pitch to ${data[0].site_domain}, ready to send`,
        input.by
      );
      return NextResponse.json({ ok: true });
    }

    case "update_outreach":
    case "follow_up":
    case "won_link": {
      if (!UUID_RE.test(input.outreach_id ?? "")) return bad("Unknown outreach");
      const { data: row } = await supabase
        .from("client_outreach")
        .select("id, site_domain, status, follow_ups, sent_at, body, approved_at, contact, note")
        .eq("id", input.outreach_id)
        .eq("scramble_user_id", id)
        .maybeSingle();
      if (!row) return bad("Unknown outreach", 404);
      const patch: Record<string, unknown> = { updated_by: input.by, updated_at: now };

      if (input.action === "follow_up") {
        if (!row.sent_at) return bad("Mark it as sent first");
        if (row.follow_ups >= MAX_FOLLOW_UPS) return bad(`No more than ${MAX_FOLLOW_UPS} follow-ups`);
        patch.follow_ups = row.follow_ups + 1;
        patch.last_contact_at = now;
      } else if (input.action === "won_link") {
        if (row.body && !row.approved_at) return bad("Approve the draft before it's sent");
        const result = await addLink(input.source_url, "outreach", { outreach_id: row.id });
        if (!result.ok) return result;
        patch.status = "won";
      } else {
        if ("status" in input) {
          if (!(input.status in OUTREACH_STATUSES)) return bad("Unknown status");
          if (row.body && !row.approved_at && input.status !== "drafted") return bad("Approve the draft before it's sent");
          if (input.status === "approved" && !row.body) return bad("Only agent drafts are approved");
          patch.status = input.status;
          if (input.status !== "drafted" && input.status !== "approved" && !row.sent_at) {
            patch.sent_at = now;
            patch.last_contact_at = now;
          }
        }
        if ("contact" in input) patch.contact = text(input.contact, 200);
        if ("note" in input) patch.note = text(input.note, 500);
      }

      const { error } = await supabase.from("client_outreach").update(patch).eq("id", row.id);
      if (error) return bad("Couldn't save", 500);
      const said =
        input.action === "follow_up" ? [`follow-up ${patch.follow_ups} of ${MAX_FOLLOW_UPS} sent`] :
        input.action === "won_link" ? ["won a link"] :
        [
          patch.status && patch.status !== row.status ? OUTREACH_STATUSES[patch.status as keyof typeof OUTREACH_STATUSES] : "",
          "contact" in patch && patch.contact !== row.contact ? (patch.contact ? `contact ${patch.contact}` : "contact cleared") : "",
          "note" in patch && patch.note !== row.note ? (patch.note ? `note: ${short(patch.note as string, 150)}` : "note cleared") : "",
        ].filter(Boolean);
      if (said.length) await logActivity(supabase, id, "backlinks", `Outreach to ${row.site_domain}: ${said.join(", ")}`, input.by);
      return NextResponse.json({ ok: true });
    }
  }

  return bad("Unknown action");
}
