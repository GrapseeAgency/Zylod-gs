import { NextRequest,NextResponse } from 'next/server'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'

/** Suspension reason/reference are private account records. A caller only
 * supplying an email or ID has not proven ownership. Password sign-in
 * returns the appropriate account-unavailable response after credential
 * verification; this deprecated lookup reveals no account existence/state. */
export async function GET(request:NextRequest){
  const rl=checkRateLimit(request,'account-status-lookup',10,60000)
  if(!rl.ok)return rateLimitResponse(rl)
  return NextResponse.json({error:'Account status details require verified sign-in or an authorized support review.',code:'PRIVATE_ACCOUNT_STATUS'},{status:403})
}
