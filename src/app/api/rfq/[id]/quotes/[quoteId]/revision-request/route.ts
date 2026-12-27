import { NextRequest,NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest,requireUserType } from '@/lib/auth'
import { resolveSupplierProfile,SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactRfqGridToken } from '@/lib/rfq-negotiated-price'
import { rfqErrorResponse,rfqTransaction } from '@/lib/rfq-write'
import { buyerRevision,revisionDecline,revisionProposal,revisionRequestView,sellerDeclineRevision } from '@/lib/rfq-revision-request'
type Context={params:Promise<{id:string;quoteId:string}>}
export async function GET(request:NextRequest,{params}:Context){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'rfq-revision-history',60,60000);if(!rl.ok)return rateLimitResponse(rl)
  const {id,quoteId}=await params,userId=auth.user.id,before=request.nextUrl.searchParams.get('beforeRevision')
  if(before!==null&&(!/^[1-9]\d*$/.test(before)||Number(before)>2147483647))return NextResponse.json({error:'Invalid revision history cursor'},{status:400})
  try{
    const q=await db.rfqQuotes.findFirst({where:{id:quoteId,rfqId:id,OR:[{rfqRequest:{buyerId:userId}},{supplier:{userId}}]},select:{id:true}})
    if(!q)return NextResponse.json({error:'Quote not found'},{status:404})
    const rows=await db.rfqQuoteRevisionRequests.findMany({where:{quoteId,...(before?{quoteRevision:{lt:Number(before)}}:{})},orderBy:{quoteRevision:'desc'},take:21})
    const page=rows.slice(0,20)
    return NextResponse.json({success:true,data:{history:page.map(revisionRequestView),nextBeforeRevision:rows.length>20?page[19].quoteRevision:null}})
  }catch(e){console.error('RFQ revision history error:',e);return NextResponse.json({error:'Internal server error'},{status:500})}
}
export async function POST(request:NextRequest,{params}:Context){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'rfq-revision-request',20,60000);if(!rl.ok)return rateLimitResponse(rl)
  const submitted=await readPurchaseInputJson(request).catch(()=>null)
  const body=revisionProposal.safeParse(submitted?.body)
  if(!body.success)return NextResponse.json({error:body.error.issues[0]?.message??'Invalid revision request'},{status:400})
  // This non-binding explicit per-line target already has a positive
  // two-decimal grid. Preserve the actual submitted digits before filing.
  if(body.data.targets?.some((target,index)=>!exactRfqGridToken(submitted?.rfqRevisionTargetPrices[index]??target.targetPricePerUnit,target.targetPricePerUnit)))
    return NextResponse.json({error:'Enter exact positive target unit prices with at most two decimal places.'},{status:400})
  const {id,quoteId}=await params,buyerId=auth.user.id
  try{const result=await rfqTransaction(id,tx=>buyerRevision(tx,id,quoteId,buyerId,body.data));return NextResponse.json({success:true,data:revisionRequestView(result.record)},{status:result.status})}
  catch(e){const known=rfqErrorResponse(e);if(known)return known;console.error('RFQ revision request error:',e);return NextResponse.json({error:'Internal server error'},{status:500})}
}
export async function PATCH(request:NextRequest,{params}:Context){
  const auth=await requireUserType(request,['supplier'])
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Supplier authentication required'},{status:401})
  const rl=checkRateLimit(request,'rfq-revision-response',20,60000);if(!rl.ok)return rateLimitResponse(rl)
  const seller=await resolveSupplierProfile(auth.user);if(!seller)return NextResponse.json(SUPPLIER_PROFILE_REQUIRED,{status:403})
  const body=revisionDecline.safeParse(await request.json().catch(()=>null))
  if(!body.success)return NextResponse.json({error:body.error.issues[0]?.message??'Invalid response'},{status:400})
  const {id,quoteId}=await params,actorId=auth.user.id
  try{const record=await rfqTransaction(id,tx=>sellerDeclineRevision(tx,id,quoteId,seller.id,actorId,body.data));return NextResponse.json({success:true,data:revisionRequestView(record)})}
  catch(e){const known=rfqErrorResponse(e);if(known)return known;console.error('RFQ revision response error:',e);return NextResponse.json({error:'Internal server error'},{status:500})}
}
