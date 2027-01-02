import Stripe from 'stripe'
import type { TierKey } from './tiers'

// Lazy singleton — mirrors lib/supabase.ts so a missing env var at build
// time doesn't crash the build, only a runtime call that actually needs it.
let _stripe: Stripe | null = null

export function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY
    if (!key) {
      throw new Error('Missing Stripe env var: STRIPE_SECRET_KEY')
    }
    _stripe = new Stripe(key, {
      apiVersion: '2026-08-26.dahlia',
    })
  }
  return _stripe
}

// Maps each subscription tier to its Stripe Price ID. Create these Products
// + Prices in the Stripe Dashboard (or via the API) and set the resulting
// price IDs as env vars — see STRIPE_SETUP.md for the walkthrough.
export function priceIdForTier(tier: TierKey): string {
  const map: Record<TierKey, string | undefined> = {
    seo: process.env.STRIPE_PRICE_SEO,
    ads: process.env.STRIPE_PRICE_ADS,
    full: process.env.STRIPE_PRICE_FULL,
  }
  const priceId = map[tier]
  if (!priceId) {
    throw new Error(`Missing Stripe price ID env var for tier "${tier}"`)
  }
  return priceId
}

// Statuses that should count as "the client has active access".
export const ACTIVE_SUBSCRIPTION_STATUSES: readonly string[] = ['active', 'trialing']

// One place that starts Stripe Checkout for a plan, so sign-up and
// re-subscribing use exactly the same settings (7-day trial, card up front).
// Only call this for an email the server has already verified belongs to
// the person asking.
export async function createCheckoutSession(email: string, tier: TierKey, appUrl: string): Promise<string> {
  const stripe = getStripe()
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    customer_email: email,
    client_reference_id: email,
    line_items: [{ price: priceIdForTier(tier), quantity: 1 }],
    subscription_data: {
      trial_period_days: 7,
      metadata: { email, tier },
    },
    metadata: { email, tier },
    allow_promotion_codes: true,
    success_url: `${appUrl}/onboarding?email=${encodeURIComponent(email)}&checkout=success`,
    cancel_url: `${appUrl}/auth/signup?tier=${tier}&checkout=cancelled`,
  })
  if (!session.url) throw new Error('Stripe returned no checkout URL')
  return session.url
}
