import { NextRequest,NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'
import { quoteRevisionHistory } from '@/lib/rfq-quote-history'
import { isCheckoutBusy } from '@/lib/checkout-write'

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string;quoteId:string}>}){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rate=checkRateLimit(request,'rfq-submitted-quote-history',60,60000)
  if(!rate.ok)return rateLimitResponse(rate)
  const before=request.nextUrl.searchParams.get('beforeRevision')
  if(before!==null&&(!/^[1-9][0-9]{0,9}$/.test(before)||Number(before)>2147483647))return NextResponse.json({error:'Invalid revision cursor'},{status:400})
  const {id,quoteId}=await params
  try{
    const data=await quoteRevisionHistory(db,id,quoteId,auth.user.id,before===null?null:Number(before))
    if(!data)return NextResponse.json({error:'Quote not found'},{status:404})
    return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}})
  }catch(e){
    if(isCheckoutBusy(e))return NextResponse.json({error:'Quote history temporarily busy.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Quote revision history error:',e)
    return NextResponse.json({error:'Quote history unavailable.'},{status:500})
  }
}
