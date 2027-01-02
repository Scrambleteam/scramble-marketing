import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUser, unauthorizedResponse } from '@/lib/api-auth'

import { META_OAUTH_STATE_COOKIE } from '@/lib/meta-oauth'

/**
 * POST /api/auth/meta/initiate
 *
 * Initiates the Meta (Facebook) OAuth flow for a client, so their dashboard
 * can pull Ads Manager performance data automatically. Mirrors
 * /api/auth/google/initiate in shape.
 *
 * Signed-in clients only, for their own account. A random state is stored in
 * an httpOnly cookie and checked in the callback, so a connection can only
 * be completed by the person who started it.
 *
 * Body (optional, kept for compatibility):
 *   clientId: string — must be the signed-in user's own email
 *
 * Returns:
 *   { authUrl: string } — redirect the user to this URL
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user?.email) return unauthorizedResponse()
    const { clientId } = await request.json().catch(() => ({}))
    const email = user.email.toLowerCase()
    if (clientId && String(clientId).toLowerCase() !== email) {
      return NextResponse.json({ error: 'You can only connect Meta to your own account' }, { status: 403 })
    }
    const nonce = crypto.randomUUID()

    const appId = process.env.META_APP_ID
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/meta/callback`

    if (!appId || !process.env.NEXT_PUBLIC_APP_URL) {
      throw new Error('Missing Meta OAuth env vars (META_APP_ID or NEXT_PUBLIC_APP_URL)')
    }

    // Scramble runs and optimizes campaigns on the client's behalf (this
    // isn't a read-only reporting tool), so this requests write access:
    //   ads_management — create/edit/pause campaigns, ad sets, ads, budgets
    //   ads_read       — pull Insights (spend, clicks, conversions) for reporting
    //   public_profile — basic profile, to show "connected as <name>"
    // ads_management is a Standard Access permission under Advanced Access
    // review — see meta-ads-worker/README.md (Tweak's existing Meta app) for
    // the App Review process. It also normally requires the client to add
    // Scramble's Business Manager as a partner (Admin or Advertiser role) on
    // their ad account, not just click through this login consent screen —
    // flag that to clients during onboarding.
    const scopes = ['ads_management', 'ads_read', 'public_profile'].join(',')

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes,
      state: nonce,
    })

    const authUrl = `https://www.facebook.com/v26.0/dialog/oauth?${params.toString()}`

    const response = NextResponse.json({ authUrl })
    response.cookies.set(META_OAUTH_STATE_COOKIE, JSON.stringify({ nonce, email }), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth/meta',
      maxAge: 600,
    })
    return response
  } catch (error) {
    console.error('[Meta OAuth initiate]', error)
    return NextResponse.json(
      { error: 'Failed to initiate Meta OAuth flow' },
      { status: 500 }
    )
  }
}
