import { NextRequest, NextResponse } from "next/server";
import { getAdminUser, unauthorizedResponse } from "@/lib/api-auth";
import { testDirectAds } from "@/lib/google-agency";

/**
 * POST /api/admin/google/test-ads
 * Admin only. Read-only check that the Google Ads API can be reached directly
 * (not through Maton). Returns { ok, message }.
 */
export async function POST(request: NextRequest) {
  const admin = await getAdminUser(request);
  if (!admin) return unauthorizedResponse("Admin access required");
  return NextResponse.json(await testDirectAds());
}
