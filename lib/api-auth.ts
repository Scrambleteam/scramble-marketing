import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAdminEmail } from "./admin";
import { isPausedClientLogin } from "./client-accounts";

/**
 * Server-side auth helper for API routes.
 *
 * Validates the Supabase session from the request cookies/headers.
 * Returns the authenticated user or null.
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const user = await getRequestUser(request);
  // Cold callers only ever use the /api/caller routes (see getCallerUser):
  // every other route treats them as signed out.
  if (user && isCallerUser(user)) return null;
  // Paused clients (Manage clients) are signed out of every route until resumed
  if (user && !isAdminEmail(user.email) && (await isPausedClientLogin(user))) return null;
  return user;
}

/** True when the user is a cold caller. The role lives in app_metadata, which only the server can set. */
export function isCallerUser(user: { app_metadata?: Record<string, unknown> } | null | undefined): boolean {
  return user?.app_metadata?.role === "caller";
}

/**
 * The signed-in user from the request, whatever their role. Only for the
 * caller helpers; everything else uses getAuthenticatedUser / getAdminUser.
 */
export async function getRequestUser(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      // Try to get token from cookies (Supabase auth stores session in cookies)
      const cookies = request.cookies;
      // Supabase default cookie is sb-<project-ref>-auth-token
      // Custom storageKey 'scramble-auth' uses sb-scramble-auth-auth-token
      let sbToken: string | null = null
      for (const cookieName of [
        'sb-nozbcpzdkivpyfxcvrah-auth-token',
        'sb-scramble-auth-auth-token',
        'scramble-auth',
        'sb-access-token'
      ]) {
        const raw = cookies.get(cookieName)?.value
        if (raw) {
          try {
            const parsed = JSON.parse(decodeURIComponent(raw))
            sbToken = parsed?.access_token || parsed
            if (sbToken) break
          } catch {
            sbToken = raw
            break
          }
        }
      }
      const accessToken = sbToken
      if (!accessToken) return null;
      return await verifyToken(accessToken);
    }

    return await verifyToken(token);
  } catch {
    return null;
  }
}

async function verifyToken(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) return null;

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  return user;
}

/**
 * Returns the signed-in user only if they are on the admin allowlist.
 */
export async function getAdminUser(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  return user && isAdminEmail(user.email) ? user : null;
}

/**
 * Return a 401 JSON response.
 */
export function unauthorizedResponse(message = "Authentication required") {
  return NextResponse.json({ error: message }, { status: 401 });
}

/**
 * Return a 403 JSON response.
 */
export function forbiddenResponse(message = "Forbidden") {
  return NextResponse.json({ error: message }, { status: 403 });
}
