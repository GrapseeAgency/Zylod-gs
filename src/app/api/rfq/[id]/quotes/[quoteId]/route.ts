import { isBasketMode, resolveAcceptedBasket, parseBasketOffer } from '@/lib/rfq-basket'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastRfqActivity } from '@/lib/rfq-activity-notice'
import { recordQuoteOutcomes,broadcastQuoteOutcomes } from '@/lib/rfq-outcomes'
import { parseRfqOffer } from '@/lib/rfq-offer'
import { resolveLiveRfqOffer } from '@/lib/rfq-live-offer'
import { rfqErrorResponse, rfqTransaction, RfqContractError } from '@/lib/rfq-write'
const RATE_LIMIT={limit:20,windowMs:60_000}
const actionSchema=z.object({action:z.enum(['accept','reject']),expectedRevision:z.number().int().nonnegative().optional()})

/** Accept precisely the quote revision the buyer reviewed. The conditional
 * RFQ row claim and quote status/revision checks protect independent runtime
 * processes and roll back the award if another buyer/seller action won. */
export async function PATCH(request:NextRequest,{params}:{params:Promise<{id:string;quoteId:string}>}) {
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'rfq-buyer-award',RATE_LIMIT.limit,RATE_LIMIT.windowMs)
  if(!rl.ok)return rateLimitResponse(rl)
  const parsed=actionSchema.safeParse(await request.json().catch(()=>null))
  if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message||'Invalid action'},{status:400})
  const {action,expectedRevision}=parsed.data,actorId=auth.user.id
  try{
    const {id,quoteId}=await params
    const result=await rfqTransaction(id,async tx=>{
      const claimed=await tx.rfqRequests.updateMany({where:{id,buyerId:actorId,status:{in:['open','quoted']}},data:{updatedAt:new Date()}})
      const rfq=await tx.rfqRequests.findFirst({where:{id,buyerId:actorId},include:{items:true}})
      if(!rfq)throw new RfqContractError('RFQ request not found',404)
      if(claimed.count!==1)throw new RfqContractError(`Cannot ${action} quotes on an RFQ with status "${rfq.status}"`)
      const quote=await tx.rfqQuotes.findFirst({where:{id:quoteId,rfqId:id},include:{supplier:{select:{userId:true}}}})
      if(!quote)throw new RfqContractError('Quote not found',404)
      if(quote.status!=='pending')throw new RfqContractError(`Quote already ${quote.status}`)
      if((expectedRevision!==undefined&&expectedRevision!==quote.revision)||(expectedRevision===undefined&&(quote.revision>0||quote.offerMode||quote.offerSnapshot)))throw new RfqContractError('The quote revision must match the one you reviewed. Refresh the request and confirm its current terms.')
      if(action==='accept' && (isBasketMode(rfq.requestMode)||quote.offerMode==='basket'))await resolveAcceptedBasket(tx,rfq,quote)
      else if(action==='accept' && (quote.offerMode==='sku'||quote.offerSnapshot||quote.offeredProductId||quote.offeredVariantId))await resolveLiveRfqOffer(tx,rfq,quote)
      const status=action==='accept'?'accepted':'rejected'
      const changed=await tx.rfqQuotes.updateMany({where:{id:quote.id,rfqId:id,status:'pending',revision:quote.revision},data:{status}})
      if(changed.count!==1)throw new RfqContractError('The quote changed. Refresh and review its current terms.')
      let rfqStatus=rfq.status
      const decisions:Parameters<typeof recordQuoteOutcomes>[2]=[{id:quote.id,revision:quote.revision,supplierId:quote.supplierId,supplier:quote.supplier,decision:action==='accept'?'accepted':'declined'}]
      if(action==='accept'){
        const pending={rfqId:id,id:{not:quote.id},status:'pending'}
        const others=await tx.rfqQuotes.findMany({where:pending,select:{id:true,revision:true,supplierId:true,supplier:{select:{userId:true}}}})
        const rejected=await tx.rfqQuotes.updateMany({where:pending,data:{status:'rejected'}})
        if(rejected.count!==others.length)throw new RfqContractError('An offer changed. Refresh the current sheets.')
        for(const other of others)decisions.push({...other,decision:'not_selected'})
        await tx.rfqRequests.update({where:{id},data:{status:'awarded'}})
        rfqStatus='awarded'
      }
      // A non-binding request never reserves or blocks an award. Once a quote
      // is decided, pending conversations about that sheet are no longer open.
      await tx.rfqQuoteRevisionRequests.updateMany({where:{status:'pending',...(action==='accept'?{quote:{rfqId:id}}:{quoteId:quote.id})},data:{status:'closed',resolvedAt:new Date()}})
      const updated=await tx.rfqQuotes.findUniqueOrThrow({where:{id:quote.id}})
      await tx.auditLogs.create({data:{actorId,action:action==='accept'?'rfq_quote_accepted':'rfq_quote_rejected',entityType:'rfqQuotes',entityId:quote.id,metadata:JSON.stringify({rfqId:id,quoteId:quote.id,revision:quote.revision,offer:parseRfqOffer(quote.offerSnapshot),lines:parseBasketOffer(quote.offerSnapshot,quote.offerMode)})}})
      await recordQuoteOutcomes(tx,id,decisions)
      return {quote:updated,rfqStatus,decisions}
    })
    const q=result.quote,event=action==='accept'?'rfq:quote-accepted':'rfq:quote-rejected'
    void Promise.allSettled([broadcastRfqActivity(id,event),broadcastQuoteOutcomes(id,result.rfqStatus,result.decisions)])
    return NextResponse.json({success:true,data:{quote:{id:q.id,rfqId:q.rfqId,supplierId:q.supplierId,pricePerUnit:q.pricePerUnit,totalPrice:q.totalPrice,deliveryDays:q.deliveryDays,message:q.message,status:q.status,createdAt:q.createdAt,revision:q.revision,offerMode:q.offerMode,offer:parseRfqOffer(q.offerSnapshot),lines:parseBasketOffer(q.offerSnapshot,q.offerMode)},rfqStatus:result.rfqStatus}})
  }catch(error){const known=rfqErrorResponse(error);if(known)return known;console.error('RFQ quote PATCH error:',error);return NextResponse.json({error:'Internal server error'},{status:500})}
}
