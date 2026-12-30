/**
 * Where invite and set-password emails send people.
 *
 * This exact URL must be listed in Supabase → Authentication → URL
 * Configuration → Redirect URLs. If it isn't, Supabase ignores it and sends
 * people to the Site URL (the homepage) instead; the homepage forwards invite
 * links here as a fallback.
 */
export const ACCEPT_INVITE_PATH = "/auth/accept-invite";
export const ACCEPT_INVITE_URL = `https://www.scramblemarketing.co.uk${ACCEPT_INVITE_PATH}`;

/** Where someone goes once their password is set */
export function homeForRole(role: unknown, isAdmin: boolean): string {
  if (isAdmin) return "/admin";
  if (role === "caller") return "/admin/app/caller";
  return "/dashboard";
}

/** Does this URL fragment or query carry a Supabase auth result (tokens or an error)? */
export function hasAuthResult(hash: string, search: string): boolean {
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  return h.has("access_token") || h.has("error_code") || h.has("error_description") || q.has("token_hash") || q.has("error_code");
}
