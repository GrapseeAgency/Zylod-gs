import { NextResponse } from 'next/server'

/** Provider sign-in requires verified provider assertions and account-link
 * ownership checks. The service is unavailable until configured. */
export async function POST() {
  return NextResponse.json({error:'Social sign-in is unavailable. Sign in with your email or phone and password, or use account recovery.',code:'SOCIAL_AUTH_UNAVAILABLE'},{status:503})
}
