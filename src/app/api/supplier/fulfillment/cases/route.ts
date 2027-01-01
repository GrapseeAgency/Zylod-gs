import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {stockHash,stockId,stockOwner,StockIssue} from '@/lib/owned-stock-register'
const j=(x:unknown,s=200)=>NextResponse.json(x,{status:s,headers:{'Cache-Control':'private, no-store'}})
/** A shop can read its own support filings and notices already addressed to
 * it, not the buyer's private complaint narrative, evidence or case thread. */
export async function GET(r:NextRequest){
 try{
  const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return j({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='supplier')return j({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const lim=checkRateLimit(r,'seller-shipment-cases',120,60000);if(!lim.ok)return rateLimitResponse(lim)
  const owner=a.user.id,p=r.nextUrl.searchParams,oid=p.get('orderId'),sid=p.get('shipmentId'),after=p.get('after'),limit=Number(p.get('limit')??20)
  if(!stockId(oid)||!stockId(sid)||!Number.isSafeInteger(limit)||limit<1||limit>50||[...p.keys()].some(k=>!['orderId','shipmentId','limit','after'].includes(k)||p.getAll(k).length!==1))return j({code:'INVALID_SHIPMENT_QUERY'},400)
  return await db.$transaction(async tx=>{
   const shop=await stockOwner(tx,owner),shipment=await tx.subOrders.findFirst({where:{id:sid,orderId:oid,supplierId:shop.id},select:{id:true}});if(!shipment)throw new StockIssue(404,'SHIPMENT_NOT_FOUND')
   const bind=stockHash([owner,shop.id,oid,sid]);let pos:{ms:number,k:string,id:string}|null=null
   if(after)try{if(after.length>2048)throw Error();const [version,scope,ms,k,id]=JSON.parse(Buffer.from(after,'base64url').toString('utf8'));if(version!==1||scope!==bind||!Number.isSafeInteger(ms)||!['own_support_ticket','delivered_case_notice'].includes(k)||!stockId(id))throw Error();pos={ms,k,id}}catch{throw new StockIssue(400,'CASE_POSITION_MISMATCH')}
   const eligible=Prisma.sql`SELECT t.id,CAST(t.createdAt AS INTEGER) ms,'own_support_ticket' AS kind,t.subject AS title,t.status AS state FROM sellerSupportTickets t WHERE t.supplierId=${shop.id} AND t.relatedShipmentId=${sid} AND t.relatedOrderId=${oid}
   UNION ALL SELECT n.id,CAST(n.createdAt AS INTEGER) ms,'delivered_case_notice' AS kind,n.title AS title,NULL AS state FROM notifications n
   WHERE n.userId=${owner} AND n.type='system' AND n.relatedComplaintTargetKind='shipment' AND n.relatedComplaintOrderId=${oid} AND n.relatedShipmentId=${sid} AND n.relatedEntityId IS NOT NULL AND n.relatedPaymentId IS NULL AND n.relatedQuoteId IS NULL AND n.relatedQuoteRevision IS NULL AND n.relatedQuoteDecision IS NULL AND n.relatedRfqRevisionRequestId IS NULL AND n.relatedRfqRevisionEvent IS NULL AND n.relatedServiceKind IS NULL AND n.relatedServiceOrderId IS NULL`
   const [{n}]=await tx.$queryRaw<{n:bigint}[]>(Prisma.sql`WITH source AS (${eligible}) SELECT count(*) n FROM source`)
   const hits=await tx.$queryRaw<{id:string,ms:bigint,kind:string,title:string,state:string|null}[]>(Prisma.sql`WITH source AS (${eligible}) SELECT * FROM source ${pos?Prisma.sql`WHERE (ms,kind,id)<(${pos.ms},${pos.k},${pos.id})`:Prisma.empty} ORDER BY ms DESC,kind DESC,id DESC LIMIT ${limit+1}`)
   const rows=hits.slice(0,limit).map(v=>({id:v.id,kind:v.kind,title:v.title,recordedStatus:v.state,recordedAt:new Date(Number(v.ms)).toISOString(),openAs:v.kind==='own_support_ticket'?'seller_ticket':'own_notification'})),last=hits[Math.min(hits.length,limit)-1]
   return j({success:true,data:{ownerId:owner,supplierProfileId:shop.id,orderId:oid,shipmentId:sid,totalMatching:Number(n),rows,next:hits.length>limit?Buffer.from(JSON.stringify([1,bind,Number(last.ms),last.kind,last.id])).toString('base64url'):null,buyerPrivateEvidenceAvailable:false,sellerSupportFilingAvailable:true}})
  })
 }catch(e){if(e instanceof StockIssue)return j({code:e.code},e.status);return j({code:'SHIPMENT_CASES_UNAVAILABLE'},503)}
}
