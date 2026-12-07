import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { DIRECTORIES, LISTING_STATUSES, PROFILE_FIELDS } from "@/lib/backlinks/directories";
import { domainOf } from "@/lib/backlinks/record";
import { checkClientLinks } from "@/lib/backlinks/check";
import { logActivity } from "@/lib/activity";

export const maxDuration = 60;

/** Map and app listings, not web pages with a link on them, so they don't go in the backlink record */
const NOT_LINK_PAGES = new Set(["google", "apple", "bing"]);

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * GET /api/admin/clients/[id]/backlinks
 * Admin only. INTERNAL. The client's business details for listings (with a first
 * draft from what we already know if none are saved) and each directory's status.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  const [{ data: profile }, { data: listings }, { data: client }, { data: ws }] = await Promise.all([
    supabase.from("client_listing_profiles").select("details, updated_by, updated_at, approved_by, approved_at").eq("scramble_user_id", id).maybeSingle(),
    supabase.from("client_listings").select("directory, status, listing_url, note, updated_by, updated_at, last_checked_at, check_result").eq("scramble_user_id", id),
    supabase.from("scramble_users").select("company_name, email, website_domain, site_url").eq("id", id).single(),
    supabase.from("client_workspace").select("brief").eq("scramble_user_id", id).maybeSingle(),
  ]);

  // First draft of the details from the client record and the brief, until the team saves their own
  let draft: Record<string, string> | null = null;
  if (!profile) {
    const brief = (ws?.brief ?? {}) as Record<string, unknown>;
    const site = client?.website_domain || (client?.site_url?.startsWith("sc-domain:") ? `https://${client.site_url.slice(10)}` : client?.site_url) || "";
    const text = (k: string) => (typeof brief[k] === "string" ? (brief[k] as string) : "");
    draft = {
      name: (client?.company_name ?? "").trim(),
      website: site,
      longDescription: text("description").slice(0, 750),
      serviceArea: text("serviceArea").slice(0, 300),
    };
  }

  return NextResponse.json({ profile, draft, listings: listings ?? [] });
}

/**
 * POST /api/admin/clients/[id]/backlinks
 * Admin only. Body is one of:
 *   { by, action: "profile", details }      save the business details (clears approval)
 *   { by, action: "approve" }               approve the saved details
 *   { by, action: "listing", directory, status, listing_url?, note? }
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

  if (input.action === "profile") {
    const raw = (input.details ?? {}) as Record<string, unknown>;
    const details: Record<string, string> = {};
    for (const f of PROFILE_FIELDS) {
      const v = typeof raw[f.key] === "string" ? (raw[f.key] as string).trim() : "";
      if (v.length > f.max) return NextResponse.json({ error: `${f.label} is too long (up to ${f.max} characters)` }, { status: 400 });
      if (v) details[f.key] = v;
    }
    const { error } = await supabase
      .from("client_listing_profiles")
      .upsert({ scramble_user_id: id, details, updated_by: input.by, updated_at: now, approved_by: null, approved_at: null });
    if (error) return NextResponse.json({ error: "Couldn't save" }, { status: 500 });
    await logActivity(supabase, id, "backlinks", "Saved the business details for listings (they need approving again)", input.by);
    return NextResponse.json({ ok: true });
  }

  if (input.action === "approve") {
    const { data, error } = await supabase
      .from("client_listing_profiles")
      .update({ approved_by: input.by, approved_at: now })
      .eq("scramble_user_id", id)
      .select("scramble_user_id");
    if (error || !data?.length) return NextResponse.json({ error: "Save the details first" }, { status: 400 });
    await logActivity(supabase, id, "backlinks", "Approved the business details for listings", input.by);
    return NextResponse.json({ ok: true });
  }

  if (input.action === "listing") {
    if (!DIRECTORIES.some((d) => d.key === input.directory)) return NextResponse.json({ error: "Unknown directory" }, { status: 400 });
    if (!(input.status in LISTING_STATUSES)) return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    let listingUrl: string | null = null;
    if (typeof input.listing_url === "string" && input.listing_url.trim()) {
      const url: string = input.listing_url.trim().slice(0, 500);
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: "The listing link must start with http" }, { status: 400 });
      listingUrl = url;
    }
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) || null : null;
    const { data: before } = await supabase.from("client_listings").select("status, listing_url").eq("scramble_user_id", id).eq("directory", input.directory).maybeSingle();
    const { error } = await supabase.from("client_listings").upsert(
      { scramble_user_id: id, directory: input.directory, status: input.status, listing_url: listingUrl, note, updated_by: input.by, updated_at: now },
      { onConflict: "scramble_user_id,directory" }
    );
    if (error) return NextResponse.json({ error: "Couldn't save" }, { status: 500 });

    const dirName = DIRECTORIES.find((d) => d.key === input.directory)?.name ?? input.directory;
    const said: string[] = [];
    if ((before?.status ?? "not_started") !== input.status) said.push(`${dirName}: ${LISTING_STATUSES[input.status as keyof typeof LISTING_STATUSES]}`);
    if ((before?.listing_url ?? null) !== listingUrl) said.push(listingUrl ? `${said.length ? "listing" : `${dirName}: listing`} ${listingUrl}` : `${said.length ? "listing link" : `${dirName}: listing link`} removed`);
    if (said.length) await logActivity(supabase, id, "backlinks", said.join(", "), input.by);

    // A live listing page is a backlink: add it to the record (once) and check it
    if (listingUrl && (input.status === "live" || input.status === "already_listed") && !NOT_LINK_PAGES.has(input.directory)) {
      const { data: added } = await supabase
        .from("client_backlinks")
        .upsert(
          { scramble_user_id: id, source_url: listingUrl, source_domain: domainOf(listingUrl), origin: "listing", directory: input.directory, added_by: input.by },
          { onConflict: "scramble_user_id,source_url", ignoreDuplicates: true }
        )
        .select("id");
      if (added?.[0]) await checkClientLinks(supabase, id, added[0].id);
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
