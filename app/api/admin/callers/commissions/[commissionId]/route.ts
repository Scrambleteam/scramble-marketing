import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * PATCH /api/admin/callers/commissions/:commissionId
 *   { action: "earned", scrambleUserId? }  first invoice cleared: release the £100
 *   { action: "void", note? }               didn't sign / outside the window
 *   { action: "pending" }                   undo either of the above
 * Admin only. Callers can only ever read their own commissions.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ commissionId: string }> }) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const { commissionId } = await params;
  if (!UUID_RE.test(commissionId)) return NextResponse.json({ error: "Unknown commission" }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const action = String(body.action ?? "");
  const supabase = createAdminSupabaseClient();
  const { data: c } = await supabase.from("caller_commissions").select("id, prospect_id").eq("id", commissionId).maybeSingle();
  if (!c) return NextResponse.json({ error: "Unknown commission" }, { status: 404 });

  if (action === "earned") {
    const clientId = typeof body.scrambleUserId === "string" && UUID_RE.test(body.scrambleUserId) ? body.scrambleUserId : null;
    await supabase
      .from("caller_commissions")
      .update({ status: "earned", cleared_at: new Date().toISOString(), cleared_by: admin.email, ...(clientId ? { scramble_user_id: clientId } : {}) })
      .eq("id", c.id);
    await supabase
      .from("caller_prospects")
      .update({ status: "signed", ...(clientId ? { scramble_user_id: clientId } : {}), updated_at: new Date().toISOString() })
      .eq("id", c.prospect_id);
    return NextResponse.json({ ok: true });
  }
  if (action === "void" || action === "pending") {
    await supabase
      .from("caller_commissions")
      .update({
        status: action,
        cleared_at: null,
        cleared_by: null,
        ...(action === "void" && typeof body.note === "string" ? { note: body.note.slice(0, 300) } : {}),
      })
      .eq("id", c.id);
    await supabase.from("caller_prospects").update({ status: "booked", updated_at: new Date().toISOString() }).eq("id", c.prospect_id).eq("status", "signed");
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
