import { NextRequest, NextResponse } from "next/server";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { testKeywordVolumes } from "@/lib/google-agency";

/**
 * POST /api/admin/google/test-keywords
 * Admin only. Body: { keywords: string[] } (up to 20). Read-only feasibility
 * test of Google Keyword Planner: UK monthly search volumes.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  const body = await request.json().catch(() => ({}));
  const keywords = Array.isArray(body?.keywords) ? body.keywords.filter((k: unknown) => typeof k === "string") : [];
  return NextResponse.json(await testKeywordVolumes(keywords));
}
