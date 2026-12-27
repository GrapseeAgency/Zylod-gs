import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'

/** Trade underwriting and servicing are not operated by this application.
 * No fabricated limit, score, approval or application receipt. Existing
 * historical credit rows are preserved for reconciliation, not advertised. */
async function unavailable(request:NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({error:'Authentication required'}, {status:401})
  return NextResponse.json({error:'Online trade credit is unavailable. For an existing arrangement, contact support.',code:'CREDIT_UNAVAILABLE'},{status:503})
}

export const GET = unavailable
export const POST = unavailable
