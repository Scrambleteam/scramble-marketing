/**
 * Server-only: writes an automatic entry to a client's activity timeline.
 * Used by the SEO, Keywords, Backlinks and Audit tabs and their background jobs,
 * so the Activity tab shows every update in one place. Internal only.
 *
 * Never throws: a failed log line must not fail the change it describes.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type ActivityArea = "seo" | "keywords" | "backlinks" | "audit";

export async function logActivity(
  supabase: SupabaseClient,
  clientId: string,
  area: ActivityArea,
  content: string,
  author = "Scramble"
): Promise<void> {
  try {
    const { error } = await supabase
      .from("client_notes")
      .insert({ scramble_user_id: clientId, type: "system", area, content: content.slice(0, 1000), author: author.slice(0, 60) });
    if (error) console.error("[activity]", error.message);
  } catch (err) {
    console.error("[activity]", err);
  }
}

/** Shortens a long value for a one-line activity entry */
export const short = (s: string | null | undefined, n = 80) => {
  const v = (s ?? "").trim();
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};
