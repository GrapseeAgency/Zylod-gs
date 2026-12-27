import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'

/** The contact-handle settings rail is not a social sign-in/OAuth link. */
export async function POST(request:NextRequest){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'profile-linked-connect',15,60000)
  if(!rl.ok)return rateLimitResponse(rl)
  return NextResponse.json({error:'OAuth account linking is not supported. Contact handles can be managed through the signed-in linked-accounts settings.',code:'ACCOUNT_LINKING_UNAVAILABLE'},{status:501})
}
