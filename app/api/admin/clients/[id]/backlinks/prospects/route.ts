import { NextRequest, NextResponse, after } from "next/server";
import { logActivity, short } from "@/lib/activity";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { TEAM_MEMBERS } from "@/lib/workspace";
import { PROSPECT_KINDS, QUALITY, domainOf } from "@/lib/backlinks/record";
import { RESEARCH_STALE_MS, draftPitch, startResearch } from "@/lib/backlinks/prospects";

// Research runs after the response (see after()) and can take a few minutes
export const maxDuration = 300;

const UUID_RE = /^[0-9a-f-]{36}$/i;
const COLUMNS =
  "id, site_url, site_domain, name, kind, reason, angle, quality, contact, contact_url, status, source, decided_by, decided_at, reject_reason, created_at";

/**
 * GET /api/admin/clients/[id]/backlinks/prospects
 * Admin only. INTERNAL. The client's link prospects and the latest research run.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  const supabase = createAdminSupabaseClient();
  const [{ data: prospects, error }, { data: runs }] = await Promise.all([
    supabase.from("client_prospects").select(COLUMNS).eq("scramble_user_id", id).order("created_at", { ascending: false }),
    supabase
      .from("backlink_agent_runs")
      .select("id, status, result_count, error, run_by, created_at, finished_at")
      .eq("scramble_user_id", id)
      .eq("kind", "research")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (error) return NextResponse.json({ error: "Couldn't load" }, { status: 500 });

  let research = runs?.[0] ?? null;
  if (research?.status === "running" && Date.now() - new Date(research.created_at).getTime() > RESEARCH_STALE_MS) {
    research = { ...research, status: "failed", error: "The research stopped before finishing. Try again." };
  }
  return NextResponse.json({ prospects: prospects ?? [], research });
}

/**
 * POST /api/admin/clients/[id]/backlinks/prospects
 * Admin only. Body has `by` (team member) and one of:
 *   research  {}                                         the agent searches the web (runs in the background)
 *   decide    { prospect_id, decision: approve|reject, reason? }
 *   draft     { prospect_id }                            the agent writes a pitch into the outreach log
 *   add       { site_url, name, kind, reason, quality, angle?, contact? }   add one by hand
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const input = await request.json().catch(() => null);
  if (!TEAM_MEMBERS.includes(input?.by)) return NextResponse.json({ error: "Choose who you are" }, { status: 400 });
  const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);
  const supabase = createAdminSupabaseClient();

  switch (input.action) {
    case "research": {
      const result = await startResearch(id, input.by);
      if ("error" in result) return bad(result.error);
      after(result.work);
      return NextResponse.json({ ok: true, runId: result.runId });
    }

    case "decide": {
      if (!UUID_RE.test(input.prospect_id ?? "")) return bad("Unknown prospect");
      if (input.decision !== "approve" && input.decision !== "reject") return bad("Approve or reject");
      const { data, error } = await supabase
        .from("client_prospects")
        .update({
          status: input.decision === "approve" ? "approved" : "rejected",
          decided_by: input.by,
          decided_at: new Date().toISOString(),
          reject_reason: input.decision === "reject" ? text(input.reason, 300) : null,
        })
        .eq("id", input.prospect_id)
        .eq("scramble_user_id", id)
        .in("status", ["suggested", "approved", "rejected"])
        .select("id");
      if (error) return bad("Couldn't save", 500);
      if (!data?.length) return bad("A pitch is already drafted for this one");
      const { data: p } = await supabase.from("client_prospects").select("name, site_domain").eq("id", input.prospect_id).maybeSingle();
      const reason = input.decision === "reject" ? text(input.reason, 300) : null;
      await logActivity(
        supabase,
        id,
        "backlinks",
        `${input.decision === "approve" ? "Approved" : "Rejected"} the link prospect ${p ? `${p.name} (${p.site_domain})` : ""}${reason ? `: ${short(reason, 150)}` : ""}`,
        input.by
      );
      return NextResponse.json({ ok: true });
    }

    case "draft": {
      if (!UUID_RE.test(input.prospect_id ?? "")) return bad("Unknown prospect");
      const result = await draftPitch(id, input.prospect_id, input.by);
      return "error" in result ? bad(result.error) : NextResponse.json({ ok: true });
    }

    case "add": {
      const url = typeof input.site_url === "string" ? input.site_url.trim().slice(0, 500) : "";
      const domain = domainOf(url);
      if (!/^https?:\/\//i.test(url) || !domain.includes(".")) return bad("The address must start with http:// or https://");
      if (!(input.kind in PROSPECT_KINDS)) return bad("Choose a type");
      if (!(input.quality in QUALITY)) return bad("Choose a quality");
      const name = text(input.name, 150);
      const reason = text(input.reason, 300);
      if (!name || !reason) return bad("Give it a name and a reason");
      const { error } = await supabase.from("client_prospects").insert({
        scramble_user_id: id,
        site_url: url,
        site_domain: domain,
        name,
        kind: input.kind,
        reason,
        angle: text(input.angle, 300),
        quality: input.quality,
        contact: text(input.contact, 200),
        status: "approved",
        source: "manual",
        decided_by: input.by,
        decided_at: new Date().toISOString(),
        created_by: input.by,
      });
      if (error) return error.code === "23505" ? bad("That site is already on the list") : bad("Couldn't save", 500);
      await logActivity(supabase, id, "backlinks", `Added the link prospect ${name} (${domain})`, input.by);
      return NextResponse.json({ ok: true });
    }
  }
  return bad("Unknown action");
}
