import { NextRequest, after } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase";
import { apiError, apiOk } from "@/lib/api-response";
import { EnquiryInput, normaliseEnquiry, validateEnquiry } from "@/lib/enquiry";
import { sendEmail } from "@/lib/email";
import { buildEnquiryEmail } from "@/lib/enquiry-email";
import { takeLimit, visitorKey } from "@/lib/rate-limit";

// Per visitor: 3 enquiries in 10 minutes, 10 a day. Across everyone: 200 a day,
// which also caps the team notification emails a flood could trigger.
const LIMITS = [
  { bucket: "contact:visitor:10m", windowSeconds: 600, max: 3, scope: "visitor" },
  { bucket: "contact:visitor:day", windowSeconds: 86_400, max: 10, scope: "visitor" },
  { bucket: "contact:all:day", windowSeconds: 86_400, max: 200, scope: "all" },
] as const;

// Anyone filling the hidden field, or sending within 2 seconds of the page
// loading, is almost certainly a bot.
const MIN_FILL_MS = 2000;

/**
 * POST /api/contact
 * Stores an enquiry from the public /contact form and notifies the team.
 *
 * Body: { name, email, company?, website?, message?, consent: true }
 */
export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiError("BAD_REQUEST", "Invalid request body", 400);
  }

  // Bot checks: answer as if it worked, so bots learn nothing
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const honeypot = typeof body.company_url === "string" ? body.company_url.trim() : "";
  const startedAt = typeof body.started_at === "number" ? body.started_at : null;
  if (honeypot || (startedAt !== null && Date.now() - startedAt < MIN_FILL_MS)) {
    console.warn("[contact] bot-like submission ignored");
    return apiOk({ id: null, name: typeof body.name === "string" ? body.name.trim().slice(0, 200) : "" });
  }

  const enquiry = normaliseEnquiry(raw);
  const errors = validateEnquiry(enquiry);
  if (Object.keys(errors).length > 0) {
    return apiError("BAD_REQUEST", "Please check the highlighted fields", 400, {
      details: errors,
      retryable: false,
    });
  }

  const visitor = visitorKey(request);
  for (const l of LIMITS) {
    const r = await takeLimit(l.bucket, l.scope === "all" ? "all" : visitor, l.windowSeconds, l.max);
    if (r === "unavailable") {
      return apiError("INTERNAL_ERROR", "We couldn't take your enquiry just now. Please email us at partnerships@scramblemarketing.co.uk instead.", 503, { retryable: true });
    }
    if (r === "limited") {
      return apiError("BAD_REQUEST", "You've sent several enquiries in a short time. Please wait a while, or email us at partnerships@scramblemarketing.co.uk.", 429, { retryable: false });
    }
  }

  try {
    const supabase = createAdminSupabaseClient();

    // A double click or a second tab sending the same enquiry: save it once
    const { data: recent, error: recentError } = await supabase
      .from("enquiries")
      .select("id, message")
      .ilike("email", enquiry.email.replace(/[\\%_]/g, (ch) => `\\${ch}`))
      .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
      .limit(5);
    if (recentError) throw recentError;
    const same = (recent ?? []).find((r) => (r.message ?? "") === (enquiry.message || ""));
    if (same) return apiOk({ id: same.id, name: enquiry.name });

    const { data, error } = await supabase
      .from("enquiries")
      .insert([
        {
          name: enquiry.name,
          email: enquiry.email,
          company: enquiry.company || null,
          website: enquiry.website || null,
          message: enquiry.message || null,
          consent_at: new Date().toISOString(),
          source: "contact_page",
        },
      ])
      .select("id")
      .single();

    if (error) {
      console.error("[contact] insert failed", error);
      return apiError("INTERNAL_ERROR", "We couldn't send your enquiry. Please try again.", 500);
    }

    // Email the team after responding, so the form isn't held up by it.
    // The enquiry is already saved, so a failed email loses nothing.
    const enquiryId = data.id as string;
    after(() => notifyTeam(enquiryId, enquiry));

    return apiOk({ id: data.id, name: enquiry.name });
  } catch (err) {
    console.error("[contact]", err);
    return apiError("INTERNAL_ERROR", "We couldn't send your enquiry. Please try again.", 500);
  }
}

async function notifyTeam(enquiryId: string, enquiry: EnquiryInput) {
  const result = await sendEmail(buildEnquiryEmail(enquiry, enquiryId));
  if (result.sent) {
    console.info(`[contact] enquiry ${enquiryId} notification sent (${result.id})`);
  } else {
    console.error(`[contact] enquiry ${enquiryId} notification NOT sent: ${result.reason}`);
  }
}
