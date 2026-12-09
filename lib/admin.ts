// Admin allowlist for the Scramble management dashboard.
// Only these emails can access the admin (/) view.
export const ADMIN_EMAILS = [
  "helloscrambleteam@gmail.com",
];

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.toLowerCase().trim());
}

// The Google account clients add as a user on their Search Console, GA4 and
// Google Ads. Only this account can be connected as the agency connection.
// It was renamed from helloscrambleteam@gmail.com (same account, same ID),
// so both names are accepted when connecting.
export const AGENCY_GOOGLE_EMAIL = "partnerships@scramblemarketing.co.uk";
export const AGENCY_GOOGLE_EMAILS = [AGENCY_GOOGLE_EMAIL, "helloscrambleteam@gmail.com"];

// The address shown to clients in every setup instruction (Search Console,
// Analytics, Ads, website logins, Google Business Profile).
export const AGENCY_CLIENT_EMAIL = AGENCY_GOOGLE_EMAIL;
export const AGENCY_PROFILE_EMAIL = AGENCY_CLIENT_EMAIL;
