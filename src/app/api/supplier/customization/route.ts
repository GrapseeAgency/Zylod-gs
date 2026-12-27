import { NextRequest,NextResponse } from 'next/server'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'

/** Legacy stub had no persistent customization or authorization. Canonical
 * store settings live at /api/supplier/storefront. */
async function unavailable(request:NextRequest){
  const auth=await requireUserType(request,['supplier'])
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Supplier authentication required'},{status:401})
  const rl=checkRateLimit(request,'legacy-store-customization',20,60000)
  if(!rl.ok)return rateLimitResponse(rl)
  return NextResponse.json({error:'Use the authenticated storefront settings endpoint for supported customization.',code:'STORE_CUSTOMIZATION_MOVED'},{status:410})
}
export const GET=unavailable
export const PATCH=unavailable
