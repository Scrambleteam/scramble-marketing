import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { checkDueLinks } from "@/lib/backlinks/check";

export const maxDuration = 60;

/**
 * POST /api/cron/backlink-checks
 *
 * Called by Supabase (pg_cron) once a day. Re-checks recorded backlinks that
 * haven't been checked in the last 7 days, oldest first, so each link is checked
 * about once a week. It needs no secret: it can only re-check links the team has
 * already recorded, and only those that are due.
 */
async function run() {
  const results = await checkDueLinks(createAdminSupabaseClient());
  return NextResponse.json({ status: "ok", ...results });
}

export const POST = run;
export const GET = run;
