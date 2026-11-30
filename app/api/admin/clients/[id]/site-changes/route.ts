import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { GithubError } from "@/lib/github";
import { verifySiteChanges } from "@/lib/site-edit/verify";

export const maxDuration = 60;

const UUID_RE = /^[0-9a-f-]{36}$/i;

/** GET /api/admin/clients/[id]/site-changes: changes the agent has prepared for this client. Admin only. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  const { data, error } = await createAdminSupabaseClient()
    .from("site_changes")
    .select("id, created_at, task_type, page_url, file_path, before_text, after_text, pr_number, pr_url, status, status_detail, created_by, merged_at, verified_at")
    .eq("scramble_user_id", id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  return NextResponse.json({ changes: data ?? [] });
}

/** POST /api/admin/clients/[id]/site-changes: re-checks open pull requests and whether merged changes are live. Admin only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  try {
    const result = await verifySiteChanges(id);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err instanceof GithubError ? err.message : "Couldn't check the changes." }, { status: 502 });
  }
}
