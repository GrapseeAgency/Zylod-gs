import { NextRequest,NextResponse } from 'next/server'
import { authenticateRequest } from './auth'
import { checkRateLimit,rateLimitResponse } from './rate-limit'
import { ListingIssue,listingRegister,visibilityReview,fileVisibility,visibilityOriginal,okListingKey } from './supplier-listing-register'

const json=(v:unknown,s=200)=>NextResponse.json(v,{status:s,headers:{'Cache-Control':'private, no-store'}})
export async function supplierListingHttp(r:NextRequest,mode:'register'|'review'|'file'|'receipt') {
  try {
    const a=await authenticateRequest(r)
    if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
    if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403)
    const gate=checkRateLimit(r,'supplier-listings-'+mode,mode==='file'?24:100,60000)
    if(!gate.ok)return rateLimitResponse(gate)
    const owner=a.user.id
    if(mode==='register')return json({success:true,data:await listingRegister(owner,r.nextUrl.searchParams)})
    if(r.nextUrl.searchParams.size)return json({code:'INVALID_LISTING_QUERY'},400)
    if(mode==='review')return json({success:true,data:await visibilityReview(owner,await r.json())})
    const k=r.headers.get('Idempotency-Key')
    if(!okListingKey(k))return json({code:'INVALID_VISIBILITY_KEY'},400)
    if(mode==='receipt'){const d=await visibilityOriginal(owner,k);return d?json({success:true,data:d}):json({code:'VISIBILITY_ORIGINAL_NOT_FOUND'},404)}
    return json({success:true,data:await fileVisibility(owner,k,await r.json())},201)
  } catch(e) {
    if(e instanceof ListingIssue)return json({code:e.code},e.status)
    if(e instanceof SyntaxError)return json({code:'INVALID_LISTING_QUERY'},400)
    return json({code:'LISTING_REGISTER_UNAVAILABLE'},503)
  }
}
