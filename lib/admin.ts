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
export const AGENCY_GOOGLE_EMAIL = "helloscrambleteam@gmail.com";

// The address shown to clients in every setup instruction (Search Console,
// Analytics, Ads, website logins, Google Business Profile). Same Google
// account as above under its new name; the sign-in and connection checks
// still use AGENCY_GOOGLE_EMAIL until the connection is moved over.
export const AGENCY_CLIENT_EMAIL = "partnerships@scramblemarketing.co.uk";
export const AGENCY_PROFILE_EMAIL = AGENCY_CLIENT_EMAIL;
