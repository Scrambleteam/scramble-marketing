// The client's "Get set up" checklist: which access we still need and how
// to give it. Pure data, safe to import in client components.

import type { ServiceKey } from "./tiers";
import type { ConnectionMode, Platform } from "./site-connection";

/** What the client view knows about the website connection (never the team's notes) */
export interface ClientSetupSite {
  platform: Platform;
  mode: ConnectionMode;
}

export type SetupKey = "search_console" | "analytics" | "ads" | "meta_ads" | "website" | "business_profile";

export interface SetupStep {
  key: SetupKey;
  title: string;
  why: string;
  /** true: connected; false: still to do; null: we can't tell from here (the client tells us) */
  done: boolean | null;
}

type Status = { status?: string } | null | undefined;

/** Connected once the team has linked the account and data is being read */
const linked = (s: Status) => !!s?.status && s.status !== "not_set_up";

const GOOGLE_WHY: Record<"search_console" | "analytics" | "ads", { title: string; why: string }> = {
  search_console: { title: "Google Search Console", why: "Shows how you appear on Google: searches, clicks and rankings." },
  analytics: { title: "Google Analytics", why: "Shows visitors to your website and the enquiries they make." },
  ads: { title: "Google Ads", why: "Shows ad spend, clicks, conversions and return on spend." },
};

export function setupSteps(
  services: ServiceKey[],
  metrics: Partial<Record<ServiceKey, Status>> | null,
  site: ClientSetupSite | null,
): SetupStep[] {
  const steps: SetupStep[] = [];
  for (const key of ["search_console", "analytics", "ads"] as const) {
    if (services.includes(key)) steps.push({ key, ...GOOGLE_WHY[key], done: linked(metrics?.[key]) });
  }
  if (services.includes("meta_ads")) {
    steps.push({
      key: "meta_ads",
      title: "Meta (Facebook & Instagram)",
      why: "Shows spend, clicks and results from your Facebook and Instagram ads.",
      done: linked(metrics?.meta_ads),
    });
  }
  steps.push({
    key: "website",
    title: "Your website",
    why: "Lets us make the SEO changes we agree with you.",
    done: site ? site.platform === "scramble_hosted" || site.mode !== "not_set_up" : false,
  });
  steps.push({
    key: "business_profile",
    title: "Google Business Profile",
    why: "Lets us keep your Google Maps and search listing up to date.",
    done: null,
  });
  return steps;
}
