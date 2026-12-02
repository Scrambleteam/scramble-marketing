# Backlinks worker: research notes (1 Dec 2026)

Status: research only, nothing built. Most sources are vendor blogs, so prices and claims need checking on each vendor's own site before buying.

## Principle
AI drafts, finds and tracks. A person (us or the client) approves and submits. Fully automated link creation (profiles, comments, forums, fake personas) is called out as spam in practitioner guidance and Google's link spam policy. Keep the same rule as the rest of the system: the team approves, nothing is posted unreviewed.

## Where the time goes today (to confirm with Gabriel)
Finding prospects, finding contacts, writing pitches, following up, listing submissions with the same business details, and checking whether links went live.

## Services that could help
| Job | Options | Notes |
|---|---|---|
| Link data and competitor gaps | Ahrefs (most recommended), Semrush, Mangools LinkMiner (cheaper) | Needed to find who links to competitors. Ahrefs/Semrush have APIs: check cost and terms |
| Outreach management | Pitchbox (agencies, scale), Respona (value, all-in-one), BuzzStream (relationships) | Respona/Pitchbox can send sequences. Keep a human approval step |
| Journalist and expert requests | Source of Sources (free), Qwoted (free tier, paid from about $49-149/mo, sources conflict), Featured, Muck Rack (expensive, journalist database) | None confirmed as UK-focused |
| Done-for-you | FatJoe, The HOTH, Loganix, Collaborator.pro, Adsy | Quality varies. Paid placements should be marked rel="sponsored" or nofollow. SEMrush once pulled its own guest post service after controversy |
| Agent tools | Apify "Backlink Building Agent" and similar | Not assessed. Treat as risky until read in detail |

## Sites an AI can create backlinks on
Honest answer: very few worth having, and most pass no link value.

**Business listings (worth doing, mostly one-off, can be prepared by AI and submitted by us or the client):**
Google Business Profile, Bing Places, Apple Business (Connect), Yell, Thomson Local, FreeIndex, Cylex, Yelp, Scoot, Hotfrog, Tipped. Main value is consistent name, address and phone number (local SEO). Whether links pass authority is unproven in the sources.

**Profiles and posts (links usually nofollow, brand and referral value only):**
LinkedIn, Facebook, X, YouTube, Reddit, Quora (consistently nofollow). Medium (mostly nofollow, sources conflict). Substack (sources conflict: test it).

**Earned links (the ones that matter, AI helps but a person approves):**
Local press and industry sites via journalist request platforms, supplier and partner pages, local sponsorships and charities, trade associations and chambers of commerce, guest posts on relevant sites, competitor-link gaps.

**Avoid:** profile-creation and web 2.0 blast lists, comment and forum spam, private blog networks, bulk guest-post marketplaces, buying unmarked links.

## Open questions
- Which of the above does Gabriel already use, and which tasks eat the most hours?
- UK-specific journalist platforms (not found in this research).
- Rules on undisclosed sponsored content (ASA/CMA): needs proper checking.
- Terms of each tool before connecting it, and whether client data would go to a new vendor (privacy policy impact).
- Test the rel attribute of any platform ourselves before counting it.

## Possible worker design (first pass)
1. Prospecting: use link data to list sites linking to competitors but not the client, ranked by relevance.
2. Listings: AI fills a per-client checklist of directories from the client's business details, the team submits, the system tracks which are live.
3. Outreach drafts: AI writes personalised pitches, the team approves each one before sending.
4. Monitoring: check whether links went live, and flag lost or toxic links.
5. Reporting: approved wins only, through the existing client updates flow.

## Which listing sites can be automated? (research, 2 Dec 2026)

Short answer: very few directly. Two have official APIs we can build against, one imports from Google, and most of the rest are reachable through a paid listings service. We will not automate browser sign-ups: they sit behind CAPTCHAs and email/phone checks, and their terms forbid bots.

| Route | Sites | What it takes |
|---|---|---|
| Our own code, official API | Google Business Profile, Apple Business (Connect) | Google: apply for Business Profile API access; the API can create, update and start verification (phone, email or postcard; the owner completes it). Apple: register as a partner, test in Apple's integration environment, and each client authorises Scramble. |
| Import | Bing Places | Imports from the Google Business Profile once someone signs in; stays in sync. Bing says more agency support is planned. No public import API found. |
| Paid listings service | Most others (Yelp, Facebook, Foursquare, Thomson Local, FreeIndex, Cylex, Scoot, Hotfrog and more) | Yext (200+ publisher integrations, has an API and reseller packages), Semrush Listing Management (resells Yext; has an API), Uberall (150+ directories, REST API), BrightLocal Citation Builder (about 80 to 100 UK sites, $2 to $3.20 per site, submitted by BrightLocal's team in about a week; an API on paid plans). Whether each API can create new locations needs checking in their docs before choosing. |
| Manual only (not found in any API) | Yell free listing, Trustpilot, trade schemes (Good Garage Scheme, WhoCanFixMyCar) | A person signs up. The agent prepares every field to copy in. |

Not available: Yelp's API (Fusion) is read-only for search and details; no public create endpoint was found for Foursquare or Facebook Pages.

Recommendation: build Google Business Profile through its API first (we already have the agency Google account), then decide on one listings service once Gabriel confirms volume and budget. A service turns most of the checklist from manual into automatic.

Sources: Google Business Profile API docs (developers.google.com/my-business), Apple Business onboarding and location API docs (business.apple.com/docs), Bing Places announcement (blogs.bing.com, Oct 2025), BrightLocal help and listings pages (help.brightlocal.com, brightlocal.com/listings-management), vendor comparison guides (localseochecklist.org, clientjoy.io). Most service figures are self-reported by vendors.
