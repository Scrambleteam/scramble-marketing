// The UK directories and listing sites in the backlinks checklist, and how far each
// can be automated. Client-safe (no server imports). Research notes: docs/backlinks-worker-research.md.
//
// How we can get a listing onto each site:
//  - api:     our own code can create or update the listing through the site's official API,
//             once we're approved as a partner and the client authorises us. The business
//             usually still has to verify (phone, email or postcard).
//  - import:  the site imports from another listing (e.g. Bing Places from Google). Someone
//             signs in once; after that it stays in sync.
//  - service: a paid listings service submits it for us through its own network
//             (Yext, Semrush Listing Management, Uberall, BrightLocal Citation Builder).
//  - manual:  a person signs up and submits; the agent prepares every field to copy in.
//             We don't automate these sign-ups: they sit behind CAPTCHAs, email and phone
//             checks, and their terms forbid bots.

export type Automation = "api" | "import" | "service" | "manual";

export const AUTOMATION: Record<Automation, { label: string; help: string }> = {
  api: { label: "API", help: "Our code can create and update it through the official API, once we're an approved partner and the client authorises us. The business may still need to verify." },
  import: { label: "Import", help: "Imports from another listing. Someone signs in once, then it stays in sync." },
  service: { label: "Via a listings service", help: "A paid listings service (such as Yext, Semrush Listing Management or BrightLocal) can submit it for us." },
  manual: { label: "Team submits", help: "A person signs up and submits. The agent prepares every field so it's copy and paste." },
};

export interface Directory {
  key: string;
  name: string;
  url: string;
  automation: Automation;
  /** Other routes that also work, e.g. a listings service as well as manual */
  alsoVia?: Automation[];
  verification: string;
  priority: 1 | 2 | 3;
  note?: string;
  /** Only relevant to some kinds of business */
  sector?: "motor";
}

export const DIRECTORIES: Directory[] = [
  { key: "google", name: "Google Business Profile", url: "https://business.google.com", automation: "api", alsoVia: ["service"], verification: "Phone, email, video or postcard, chosen by Google", priority: 1, note: "The most important listing. The Business Profile API can create and update it after Google approves our API access." },
  { key: "apple", name: "Apple Business (Connect)", url: "https://business.apple.com", automation: "api", alsoVia: ["service"], verification: "The client authorises Scramble as a partner", priority: 1, note: "Apple Maps and Siri. Partner API needs registration with Apple." },
  { key: "bing", name: "Bing Places", url: "https://www.bingplaces.com", automation: "import", alsoVia: ["service"], verification: "Imported from Google, or phone or postcard", priority: 1, note: "Import from the Google Business Profile once it's live." },
  { key: "facebook", name: "Facebook page", url: "https://www.facebook.com/pages/create", automation: "manual", alsoVia: ["service"], verification: "Owner's Facebook account", priority: 1 },
  { key: "yell", name: "Yell", url: "https://www.yell.com/free-listing/", automation: "manual", verification: "Phone or email", priority: 1, note: "The UK's biggest directory. Free listing; paid upgrades are optional." },
  { key: "yelp", name: "Yelp", url: "https://biz.yelp.co.uk", automation: "manual", alsoVia: ["service"], verification: "Phone or email", priority: 2 },
  { key: "thomson", name: "Thomson Local", url: "https://www.thomsonlocal.com", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 2 },
  { key: "freeindex", name: "FreeIndex", url: "https://www.freeindex.co.uk", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 2 },
  { key: "foursquare", name: "Foursquare", url: "https://foursquare.com/products/business-listings/", automation: "manual", alsoVia: ["service"], verification: "Phone or email", priority: 2, note: "Feeds location data to many apps." },
  { key: "trustpilot", name: "Trustpilot", url: "https://business.trustpilot.com", automation: "manual", verification: "Business email on the website's domain", priority: 2, note: "Reviews as well as a listing." },
  { key: "cylex", name: "Cylex UK", url: "https://www.cylex-uk.co.uk", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 3 },
  { key: "scoot", name: "Scoot", url: "https://www.scoot.co.uk", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 3 },
  { key: "hotfrog", name: "Hotfrog", url: "https://www.hotfrog.co.uk", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 3 },
  { key: "tipped", name: "Tipped", url: "https://www.tipped.co.uk", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 3 },
  { key: "brownbook", name: "Brownbook", url: "https://www.brownbook.net", automation: "manual", alsoVia: ["service"], verification: "Email", priority: 3 },
  { key: "goodgarage", name: "Good Garage Scheme", url: "https://www.goodgaragescheme.com", automation: "manual", verification: "Membership application", priority: 2, sector: "motor", note: "Garages only. Membership, not just a listing." },
  { key: "whocanfixmycar", name: "WhoCanFixMyCar", url: "https://www.whocanfixmycar.com", automation: "manual", verification: "Garage sign-up", priority: 2, sector: "motor" },
];

export const LISTING_STATUSES = {
  not_started: "Not started",
  already_listed: "Already listed",
  in_progress: "In progress",
  submitted: "Submitted",
  verifying: "Waiting for verification",
  live: "Live",
  not_suitable: "Not suitable",
} as const;
export type ListingStatus = keyof typeof LISTING_STATUSES;

/** The business details copied to every directory. Same everywhere: that consistency is most of the value. */
export const PROFILE_FIELDS: { key: string; label: string; hint?: string; max: number; long?: boolean }[] = [
  { key: "name", label: "Business name", hint: "Exactly as it should appear everywhere", max: 120 },
  { key: "address", label: "Street address", max: 200 },
  { key: "town", label: "Town or city", max: 80 },
  { key: "postcode", label: "Postcode", max: 10 },
  { key: "phone", label: "Phone", hint: "One number, written the same way everywhere", max: 30 },
  { key: "website", label: "Website", max: 200 },
  { key: "email", label: "Public email", max: 200 },
  { key: "hours", label: "Opening hours", hint: "e.g. Mon–Fri 8:00–17:30, Sat 9:00–13:00", max: 300 },
  { key: "categories", label: "Categories", hint: "Main category first, e.g. Van servicing, MOT testing centre", max: 300 },
  { key: "shortDescription", label: "Short description", hint: "Up to 160 characters", max: 160, long: true },
  { key: "longDescription", label: "Long description", hint: "Up to 750 characters", max: 750, long: true },
  { key: "serviceArea", label: "Areas served", max: 300 },
];

/** The phases of the backlinks worker, shown on the tab so everyone can see the plan */
export const PHASES = [
  { n: 0, title: "Foundations", status: "done" as const, text: "This tab: one approved set of business details, and a checklist of UK directories with their status. Each directory is checked for an existing listing first, so nothing is duplicated." },
  { n: 1, title: "Link record and weekly checks", status: "done" as const, text: "Every backlink and every outreach attempt recorded in one place: linking page, domain, quality, dofollow or nofollow, anchor text and status. A weekly check flags new and lost links." },
  { n: 2, title: "Opportunity research", status: "next" as const, text: "The agent searches the web for relevant local, trade and community sites and their published contact; the team approves each one. Competitor link gaps come once we choose a link data tool (Semrush or Ahrefs)." },
  { n: 3, title: "Outreach", status: "later" as const, text: "The agent drafts each pitch and the team approves every one (built: sent by hand for now). Then it sends from a dedicated Scramble mailbox, follows up at most once or twice, tracks replies and flags conversations that need a person." },
  { n: 4, title: "Listings automation", status: "later" as const, text: "Google Business Profile through its API first, then a listings service so one set of details reaches most directories automatically." },
  { n: 5, title: "Monthly backlink report", status: "later" as const, text: "Linking URL, quality, dofollow or nofollow, anchor text, new and lost links, referring domains. Approved by the team before it reaches the client." },
];
