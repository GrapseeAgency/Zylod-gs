import {parseReviewedSampleItem,sameSampleItem,sampleItem} from '@/lib/sample-request-terms'
import {validReviewedPurchaseBasisDigits} from '@/lib/purchase-basis-precondition'
import { stockBalance } from '@/lib/rfq-stock'
import { revisionRequestView } from '@/lib/rfq-revision-request'
import { isBasketMode, basketPrices, parseBasketOffer, priceBasket } from '@/lib/rfq-basket'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { broadcastRfqActivity } from '@/lib/rfq-activity-notice'
import { advisoryQuoteQuantity, exactNewRfqOffer, matchesRequestedSku, orderableRequestQuantity, parseRequestedSku, parseRfqOffer, rfqSku, type RfqOffer } from '@/lib/rfq-offer'
import { rfqErrorResponse, rfqTransaction, RfqContractError } from '@/lib/rfq-write'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactNegotiatedPriceToken } from '@/lib/rfq-negotiated-price'
import { roundQty } from '@/lib/product-contract'

const QUOTE_LIMIT = { limit:20, windowMs:60_000 }
const quoteBodySchema=z.object({
  expectedItem:z.unknown().optional(),lines:basketPrices.optional(),pricePerUnit:z.number().positive().optional(), deliveryDays:z.number().int().min(0).max(365).optional(), message:z.string().max(2000).optional(),
  offeredProductId:z.string().min(1).nullable().optional(), offeredVariantId:z.string().min(1).nullable().optional(), expectedRevision:z.number().int().nonnegative().optional(),
}).strict()
function quoteView(q:{id:string;rfqId:string;supplierId:string;pricePerUnit:number|null;totalPrice:number;deliveryDays:number|null;message:string|null;status:string;createdAt:Date;revision:number;offerSnapshot:string|null;offerMode:string|null}) {
  return {id:q.id,rfqId:q.rfqId,supplierId:q.supplierId,pricePerUnit:q.pricePerUnit,totalPrice:q.totalPrice,deliveryDays:q.deliveryDays,message:q.message,status:q.status,createdAt:q.createdAt.toISOString(),revision:q.revision,offerMode:q.offerMode,offer:parseRfqOffer(q.offerSnapshot),lines:parseBasketOffer(q.offerSnapshot,q.offerMode)}
}

/** A seller can negotiate an inquiry-only price, or explicitly bind their own
 * approved one-SKU inventory offer. The request row is claimed before any
 * quote reads/updates, so concurrent edits/awards cannot change a decided offer. */
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const auth=await requireUserType(request,['supplier'])
  if(!auth.authenticated || !auth.user)return NextResponse.json({error:auth.error||'Supplier authentication required'},{status:401})
  const rl=checkRateLimit(request,'supplier-rfq-quote',QUOTE_LIMIT.limit,QUOTE_LIMIT.windowMs)
  if(!rl.ok)return rateLimitResponse(rl)
  const profile=await resolveSupplierProfile(auth.user)
  if(!profile)return NextResponse.json(SUPPLIER_PROFILE_REQUIRED,{status:403})
  const submitted=await readPurchaseInputJson(request).catch(()=>null)
  const parsed=quoteBodySchema.safeParse(submitted?.body)
  if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message||'Invalid quote'},{status:400})
  const input=parsed.data, actorId=auth.user.id
  const hasReview=input.expectedItem!==undefined,review=hasReview?parseReviewedSampleItem(input.expectedItem):null
  if(hasReview&&(!review||!input.offeredProductId||input.lines!==undefined||review.productId!==input.offeredProductId||review.variantId!==(input.offeredVariantId??null)||review.supplierId!==profile.id||!validReviewedPurchaseBasisDigits(submitted?.reviewedItemBundleSize,{unit:review.baseUnit,bundleSize:review.bundleSize})))return NextResponse.json({error:'Review the exact offered item, supplier, option and purchasing unit.'},{status:400})
  const changed=()=>new RfqContractError('The supplier SKU, option or pack changed. Review the current listing before sending your quote.',409,undefined,'supplier_offer_item_changed')
  if(input.offeredVariantId && !input.offeredProductId)return NextResponse.json({error:'Choose the offered product before its variant'},{status:400})
  try{
    const {id}=await params
    const quote=await rfqTransaction(id,async tx=>{
      const claimed=await tx.rfqRequests.updateMany({where:{id,status:{in:['open','quoted']}},data:{updatedAt:new Date()}})
      const rfq=await tx.rfqRequests.findUnique({where:{id},include:{items:true}})
      if(!rfq)throw new RfqContractError('RFQ request not found',404)
      if(claimed.count!==1)throw new RfqContractError(`Cannot quote on an RFQ with status "${rfq.status}"`)
      if(rfq.deadline && rfq.deadline.getTime()<Date.now())throw new RfqContractError('The quoting deadline has passed — quotes are closed.')
      const requested=parseRequestedSku(rfq.requestedSkuSnapshot)
      if(rfq.requestedSkuSnapshot && !requested)throw new RfqContractError('The original requested SKU could not be verified. Ask the buyer to make a new request.')
      const linkedId=rfq.productId ?? requested?.productId
      const linked=linkedId ? await tx.products.findFirst({where:{id:linkedId,supplierId:profile.id,isActive:true,isApproved:true}}):null
      if(linkedId && !linked)throw new RfqContractError('Only the owner of the linked live listing may quote for this product. Use a freeform sourcing request to compare other suppliers.')
      const existing=await tx.rfqQuotes.findMany({where:{rfqId:id,supplierId:profile.id},take:2})
      if(existing.length>1)throw new RfqContractError('Conflicting historical quotes need review before another quote can be submitted.')
      const own=existing[0]
      if(own?.status && own.status!=='pending')throw new RfqContractError(`Your quote on this RFQ is already ${own.status}`)
      if(input.expectedRevision!==undefined && (!own || input.expectedRevision!==own.revision))throw new RfqContractError('The quote changed. Refresh and review its latest revision.')
      if(own && (own.offerMode || own.offerSnapshot || input.offeredProductId!==undefined) && input.expectedRevision===undefined)throw new RfqContractError('Review the latest quote revision before changing an explicit SKU offer.')
      // A legacy client may edit an inquiry-only quote. It cannot accidentally
      // remove a previously explicit offer by simply omitting its SKU fields.
      if(!isBasketMode(rfq.requestMode) && (own?.offerMode||own?.offerSnapshot) && input.offeredProductId===undefined)throw new RfqContractError('Select an offered SKU or explicitly choose inquiry only in the current quote editor.')
      let data:{pricePerUnit:number|null;totalPrice:number;deliveryDays:number|null;message:string|null;offeredProductId:string|null;offeredVariantId:string|null;offerSnapshot:string|null;offerMode:string|null}
      if(isBasketMode(rfq.requestMode)){
        if(!input.lines || input.pricePerUnit!==undefined || input.offeredProductId!==undefined || input.offeredVariantId!==undefined)throw new RfqContractError('Quote each basket item separately, without an overall unit price or substitute SKU.',400)
        if(input.lines.some((line,index)=>!exactNegotiatedPriceToken(submitted?.rfqLinePrices[index]??line.pricePerUnit,line.pricePerUnit)))throw new RfqContractError('Enter exact positive negotiated unit prices with at most two decimal places for every basket line.',400)
        const result=await priceBasket(tx,rfq.items,profile.id,input.lines,rfq.requestMode,submitted?.supplierQuoteLinePackSizes)
        data={pricePerUnit:null,totalPrice:result.totalPrice,deliveryDays:input.deliveryDays??null,message:input.message??null,
          offeredProductId:null,offeredVariantId:null,offerMode:'basket',offerSnapshot:JSON.stringify(result.resolved.map(r=>r.offer))}
      }else{
        if(input.lines!==undefined || input.pricePerUnit===undefined)throw new RfqContractError('A single-price quote is required for this request. Basket lines are only valid for an explicit basket.',400)
        let offer:RfqOffer|null=null
        if(input.offeredProductId){
          const quantity=orderableRequestQuantity(rfq)
          if(quantity===null)throw new RfqContractError('A convertible quote requires one explicit quantity and matching purchase unit. Mixed-item or description-only requests remain inquiry only.')
          if(linkedId && linkedId!==input.offeredProductId)throw new RfqContractError('The offer must use the buyer’s exact linked product.')
          const product=await tx.products.findFirst({where:{id:input.offeredProductId,supplierId:profile.id,isActive:true,isApproved:true},include:{variants:true}})
          if(!product)throw review?changed():new RfqContractError('Choose your own live, approved marketplace listing.')
          const variant=input.offeredVariantId?product.variants.find(v=>v.id===input.offeredVariantId):null
          if((input.offeredVariantId && !variant)||(!input.offeredVariantId&&product.variants.length))throw review?changed():new RfqContractError('Choose an exact variant belonging to the offered product.')
          const sku=rfqSku(product,variant)
          if(review&&(!sku||!sameSampleItem(review,sampleItem(sku,product.variants.length>0))))throw changed()
          if(!sku || sku.unit!==rfq.unit)throw new RfqContractError('The offered listing’s purchase unit must match the request — individual pieces and bundles are not interchangeable.')
          if(rfq.requestedVariantId && sku.variantId!==rfq.requestedVariantId)throw new RfqContractError('The offer must use the buyer’s exact requested variant.')
          if(requested && !matchesRequestedSku(requested,sku))throw new RfqContractError('The requested product/variant or packaging changed. Ask the buyer to make a new request.')
          const available=Math.min(stockBalance(product.stockQuantity),stockBalance(variant?.stockQuantity??product.stockQuantity))
          if(quantity>available)throw new RfqContractError('Not enough sellable stock for this explicit SKU offer.',409,available)
          if(!exactNegotiatedPriceToken(submitted?.rfqPricePerUnit??input.pricePerUnit,input.pricePerUnit) || roundQty(input.pricePerUnit)!==input.pricePerUnit || roundQty(input.pricePerUnit)<=0)throw new RfqContractError('Enter a positive negotiated unit price with at most two decimal places.',400)
          offer=exactNewRfqOffer(sku,quantity,input.pricePerUnit)
          if(!offer)throw new RfqContractError('The negotiated line must have a positive representable total in BDT.',400)
        }
        const totalPrice=offer?.totalPrice ?? input.pricePerUnit*advisoryQuoteQuantity(rfq)
        if(!Number.isFinite(totalPrice)||totalPrice<=0)throw new RfqContractError('The quoted total must be finite and greater than zero.',400)
        data={pricePerUnit:input.pricePerUnit,totalPrice,deliveryDays:input.deliveryDays??null,message:input.message??null,
          offeredProductId:offer?.productId??null,offeredVariantId:offer?.variantId??null,offerSnapshot:offer?JSON.stringify(offer):null,offerMode:input.offeredProductId===undefined?null:offer?'sku':'inquiry'}
      }
      let saved
      if(own){
        const updated=await tx.rfqQuotes.updateMany({where:{id:own.id,status:'pending',revision:own.revision},data:{...data,revision:{increment:1}}})
        if(updated.count!==1)throw new RfqContractError('The quote changed. Refresh and review its latest revision.')
        saved=await tx.rfqQuotes.findUniqueOrThrow({where:{id:own.id}})
      }else saved=await tx.rfqQuotes.create({data:{...data,rfqId:id,supplierId:profile.id,revision:data.offerMode===null?0:1}})
      if(own){
        const replied=await tx.rfqQuoteRevisionRequests.updateMany({where:{quoteId:saved.id,quoteRevision:own.revision,status:'pending'},data:{status:'revised',responseRevision:saved.revision,resolvedAt:new Date()}})
        if(replied.count){
          const decision=await tx.rfqQuoteRevisionRequests.findUniqueOrThrow({where:{quoteId_quoteRevision:{quoteId:saved.id,quoteRevision:own.revision}},select:{id:true}})
          await tx.notifications.create({data:{userId:rfq.buyerId,type:'system',relatedEntityId:id,relatedQuoteId:saved.id,
            relatedQuoteRevision:saved.revision,relatedRfqRevisionRequestId:decision.id,relatedRfqRevisionEvent:'revised',
            title:'Supplier revised your quote',body:'Review the new complete quote. Your requested prices were not accepted automatically.'}})
        }
      }
      if(rfq.status==='open')await tx.rfqRequests.update({where:{id},data:{status:'quoted'}})
      await tx.auditLogs.create({data:{actorId,action:'rfq_quoted',entityType:'rfqRequests',entityId:id,metadata:JSON.stringify({actorType:'supplier',supplierId:profile.id,rfqId:id,quoteId:saved.id,before:own?quoteView(own):null,after:quoteView(saved)})}})
      const negotiation=own&&isBasketMode(rfq.requestMode)?await tx.rfqQuoteRevisionRequests.findFirst({where:{quoteId:saved.id},orderBy:{quoteRevision:'desc'}}):null
      return {...saved,revisionRequest:revisionRequestView(negotiation??undefined)}
    })
    void broadcastRfqActivity(id,'rfq:new-quote')
    return NextResponse.json({success:true,data:{...quoteView(quote),revisionRequest:quote.revisionRequest}},{status:201})
  }catch(error){
    const known=rfqErrorResponse(error);if(known)return known
    console.error('Supplier RFQ quote POST error:',error)
    return NextResponse.json({error:'Internal server error'},{status:500})
  }
}
