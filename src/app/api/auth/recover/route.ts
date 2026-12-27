import { NextResponse } from 'next/server'

/** Identity/security-team recovery is not a password reset. No operator
 * recovery queue has been configured; keep this promise unavailable. */
export async function POST() {
  return NextResponse.json({error:'Identity recovery is not available online yet. Use password reset if you have access to your email, or contact support.',code:'RECOVERY_UNAVAILABLE'}, {status:503})
}
