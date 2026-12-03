// Labels and types for the backlink record and the outreach log. Client-safe (no server imports).

export const LINK_ORIGINS = {
  listing: "Directory listing",
  outreach: "Outreach",
  earned: "Earned (press, partner, sponsor)",
  found: "Found (already existed)",
  paid: "Paid placement",
} as const;
export type LinkOrigin = keyof typeof LINK_ORIGINS;

export const LINK_STATUSES = {
  pending: "Not seen yet",
  live: "Live",
  lost: "Lost",
} as const;
export type LinkStatus = keyof typeof LINK_STATUSES;

export const QUALITY = { high: "High", medium: "Medium", low: "Low" } as const;
export type Quality = keyof typeof QUALITY;

export const REL_LABELS = { follow: "Dofollow", nofollow: "Nofollow", sponsored: "Sponsored", ugc: "UGC" } as const;
export type Rel = keyof typeof REL_LABELS;

export const OUTREACH_STATUSES = {
  drafted: "Drafted",
  approved: "Approved: ready to send",
  sent: "Sent",
  replied: "Replied: needs a person",
  won: "Won a link",
  declined: "Declined",
  no_reply: "No reply",
} as const;
export type OutreachStatus = keyof typeof OUTREACH_STATUSES;

export const CHANNELS = { email: "Email", form: "Contact form", phone: "Phone", social: "Social", other: "Other" } as const;
export type Channel = keyof typeof CHANNELS;

/** Gabriel: one or two follow-ups at most */
export const MAX_FOLLOW_UPS = 2;

export interface Backlink {
  id: string;
  source_url: string;
  source_domain: string;
  origin: LinkOrigin;
  directory: string | null;
  outreach_id: string | null;
  quality: Quality | null;
  status: LinkStatus;
  target_url: string | null;
  anchor_text: string | null;
  rel: Rel | null;
  first_live_at: string | null;
  lost_at: string | null;
  last_checked_at: string | null;
  check_result: string | null;
  note: string | null;
  added_by: string | null;
  created_at: string;
}

export interface Outreach {
  id: string;
  site_url: string;
  site_domain: string;
  contact: string | null;
  channel: Channel;
  pitch: string | null;
  status: OutreachStatus;
  follow_ups: number;
  sent_at: string | null;
  last_contact_at: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string;
  prospect_id: string | null;
  subject: string | null;
  body: string | null;
  approved_by: string | null;
  approved_at: string | null;
}

export const PROSPECT_KINDS = {
  local_news: "Local news",
  roundup: "Local round-up or guide",
  association: "Association or chamber",
  supplier_partner: "Supplier or partner",
  community: "Community, charity or sponsorship",
  industry: "Industry or trade site",
  blog: "Blog",
  other: "Other",
} as const;
export type ProspectKind = keyof typeof PROSPECT_KINDS;

export const PROSPECT_STATUSES = {
  suggested: "Suggested",
  approved: "Approved",
  rejected: "Rejected",
  drafted: "Pitch drafted",
} as const;
export type ProspectStatus = keyof typeof PROSPECT_STATUSES;

export interface Prospect {
  id: string;
  site_url: string;
  site_domain: string;
  name: string;
  kind: ProspectKind;
  reason: string;
  angle: string | null;
  quality: Quality;
  contact: string | null;
  contact_url: string | null;
  status: ProspectStatus;
  source: "agent" | "manual" | "link_tool";
  decided_by: string | null;
  decided_at: string | null;
  reject_reason: string | null;
  created_at: string;
}

export interface ResearchRun {
  id: string;
  status: "running" | "done" | "failed";
  result_count: number;
  error: string | null;
  run_by: string | null;
  created_at: string;
  finished_at: string | null;
}

/** example.co.uk from https://www.example.co.uk/page */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}
