// Website connection: shared labels and the instructions we give clients.
// Pure data, safe to import in client components. No passwords or keys live here.

export type Platform = "unknown" | "wordpress" | "shopify" | "webflow" | "wix" | "squarespace" | "scramble_hosted" | "custom" | "other";
export type ConnectionMode = "not_set_up" | "manual" | "connected";

export const PLATFORMS: Record<Platform, string> = {
  unknown: "Not sure yet",
  wordpress: "WordPress",
  shopify: "Shopify",
  webflow: "Webflow",
  wix: "Wix",
  squarespace: "Squarespace",
  scramble_hosted: "Built and hosted by Scramble",
  custom: "Custom-built (a developer looks after it)",
  other: "Something else",
};

export const MODES: Record<ConnectionMode, { label: string; help: string }> = {
  not_set_up: { label: "Not set up", help: "We can look at the site but have no way to change it. The agent can only suggest." },
  manual: { label: "Manual access", help: "We have our own login on the site. The agent prepares the work and the team applies it." },
  connected: { label: "Connected", help: "GitHub is connected: the agent can open pull requests with changes you approve. You merge them to publish." },
};

export interface SiteConnection {
  platform: Platform;
  mode: ConnectionMode;
  site_url: string | null;
  notes: string | null;
  detected_platform: string | null;
  detected_at: string | null;
  updated_at: string | null;
  updated_by: string | null;
  github_repo: string | null;
  github_branch: string;
  github_status: "untested" | "ok" | "failed";
  github_checked_at: string | null;
  github_detail: string | null;
}

/** The steps a client follows to give Scramble its own limited login, per platform */
export function websiteAccessSteps(platform: Platform, agencyEmail: string): string[] {
  const steps: Record<Platform, string[]> = {
    wordpress: [
      "In your WordPress dashboard, go to Users → Add New.",
      `Add ${agencyEmail} with the role Editor (not Administrator).`,
      "Save. WordPress emails us a link to set up the login.",
    ],
    shopify: [
      "In Shopify, go to Settings → Users and permissions → Add staff.",
      `Add ${agencyEmail}.`,
      "Give access to Online Store and Products only (no billing or settings), then send the invite.",
    ],
    webflow: [
      "In Webflow, open your site and go to Share (or Project settings → Members).",
      `Invite ${agencyEmail} as an Editor or Designer for this site only.`,
    ],
    wix: [
      "In your Wix dashboard, go to Settings → Roles & permissions → Invite people.",
      `Invite ${agencyEmail} with the Website Manager or Content Editor role, not Admin.`,
    ],
    squarespace: [
      "In Squarespace, go to Settings → Permissions → Invite Contributor.",
      `Invite ${agencyEmail} as a Content Editor, or Website Editor if we need to change the layout.`,
    ],
    scramble_hosted: ["Nothing to do. We host your site, so we already have access."],
    custom: [
      "Please ask your web developer or hosting company to give us access, or to make the changes we send them.",
      `Send them our contact ${agencyEmail} so they can reach us.`,
    ],
    other: ["Please tell us which system your website uses, and we will send the right steps."],
    unknown: ["Please tell us which system your website uses (for example WordPress or Shopify), and we will send the right steps."],
  };
  return steps[platform] ?? steps.unknown;
}

/** What to ask the client to do, so Scramble gets its own limited login */
export function accessInstructions(platform: Platform, agencyEmail: string): string {
  const intro = `Please give the Scramble team its own login on your website, so we can make the SEO changes we agree with you. You stay the owner, and you can remove us at any time.`;
  return [intro, "", ...websiteAccessSteps(platform, agencyEmail).map((s, i) => `${i + 1}. ${s}`), "", "Let us know when it's done and we'll check we can see the site."].join("\n");
}
