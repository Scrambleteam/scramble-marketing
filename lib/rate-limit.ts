/**
 * Server-only: rate limits for public forms (take_rate_limit, migration 039).
 *
 * Visitors are counted by a salted hash of their IP address, never the
 * address itself, and the counts are cleared after a day. Fails closed: if
 * the limit can't be checked, the request is refused.
 */

import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { createAdminSupabaseClient } from "./supabase";

export type LimitResult = "ok" | "limited" | "unavailable";

const SALT = process.env.RATE_LIMIT_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || "scramble";

export function hashKey(value: string): string {
  return createHash("sha256").update(`${SALT}:${value}`).digest("hex").slice(0, 32);
}

export function visitorKey(request: NextRequest): string {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return hashKey(`ip:${ip}`);
}

/** Counts one attempt in `bucket` for `keyHash`; "limited" once `max` is reached within the window. */
export async function takeLimit(bucket: string, keyHash: string, windowSeconds: number, max: number): Promise<LimitResult> {
  try {
    const { data, error } = await createAdminSupabaseClient().rpc("take_rate_limit", {
      p_bucket: bucket,
      p_key_hash: keyHash,
      p_window_seconds: windowSeconds,
      p_max: max,
    });
    if (error) {
      console.error("[rate limit] check failed; refusing", bucket, error.message);
      return "unavailable";
    }
    return data === true ? "ok" : "limited";
  } catch (err) {
    console.error("[rate limit] check failed; refusing", bucket, err instanceof Error ? err.message : err);
    return "unavailable";
  }
}
