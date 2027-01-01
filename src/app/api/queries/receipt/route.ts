import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {db} from '@/lib/db'
import {privateInquiryOriginal,validInquiryKey} from '@/lib/private-inquiry-original'

const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest){
  try{
    const a=await authenticateRequest(r)
    if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
    if(a.user.userType!=='buyer')return json({code:'BUYER_ROLE_REQUIRED'},403)
    const limit=checkRateLimit(r,'private-inquiry-original-read',100,60_000)
    if(!limit.ok){const res=rateLimitResponse(limit);res.headers.set('Cache-Control','private, no-store');return res}
    const params=r.nextUrl.searchParams,seller=params.get('supplierId'),key=r.headers.get('Idempotency-Key')
    if(!validInquiryKey(key)||!seller||seller!==seller.trim()||seller.length>64||[...params.keys()].length!==1)return json({code:'INVALID_INQUIRY_ORIGINAL'},400)
    const original=await db.$transaction(tx=>privateInquiryOriginal(tx,a.user!.id,seller,key))
    return original?json({success:true,data:original}):json({code:'INQUIRY_ORIGINAL_NOT_FOUND'},404)
  }catch{return json({code:'INQUIRY_ORIGINAL_UNAVAILABLE'},503)}
}
