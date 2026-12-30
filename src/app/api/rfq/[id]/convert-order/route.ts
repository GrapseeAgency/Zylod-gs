import {selectedShippingAddress,shippingAddressError} from '@/lib/reviewed-shipping-address'
import {revisionValid} from '@/lib/address-book-version'
import { stockChange } from '@/lib/rfq-stock'
import { isBasketMode, resolveAcceptedBasket } from '@/lib/rfq-basket'
import { roundQty } from '@/lib/product-contract'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastRfqActivity } from '@/lib/rfq-activity-notice'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { snapshotOrderFinancials } from '@/lib/order-financials'
import { buildAddressSnapshot } from '@/lib/addresses'
import { resolveLiveRfqOffer } from '@/lib/rfq-live-offer'
import { rfqErrorResponse, rfqTransaction, RfqContractError } from '@/lib/rfq-write'

const RATE_LIMIT={limit:20,windowMs:60_000}
const convertSchema=z.object({shippingAddressId:z.string().min(1,'Choose a delivery address'),expectedShippingAddressRevision:z.string().refine(revisionValid,'Invalid reviewed address revision.').optional(),shippingAgreedSeparately:z.literal(true,{message:'Confirm delivery costs will be agreed separately'})}).strict()

/** Convert one accepted negotiated SKU or a complete, single-supplier basket into one unpaid order. Product,
 * variant, quantity, seller and pricing come from agreed server records — not
 * the conversion body. Stock and conversion stamp share a single transaction. */
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'rfq-buyer-convert',RATE_LIMIT.limit,RATE_LIMIT.windowMs)
  if(!rl.ok)return rateLimitResponse(rl)
  const buyerId=auth.user.id
  const {id}=await params
  try{
    // Never leak existence or consume a body twice if a safe DB retry runs.
    if(!await db.rfqRequests.findFirst({where:{id,buyerId},select:{id:true}}))throw new RfqContractError('RFQ request not found',404)
    let body:unknown
    try{const text=await request.text();body=text.trim()?JSON.parse(text):{}}catch{throw new RfqContractError('Invalid JSON body',400)}
    const parsed=convertSchema.safeParse(body)
    if(!parsed.success)throw new RfqContractError(parsed.error.issues[0]?.message||'Invalid address or shipping consent',400)
    const result=await rfqTransaction(id,async tx=>{
      // Claim the awarded request before reading offer/stock.
      const claimed=await tx.rfqRequests.updateMany({where:{id,buyerId,status:'awarded',convertedOrderId:null},data:{updatedAt:new Date()}})
      const rfq=await tx.rfqRequests.findFirst({where:{id,buyerId},include:{items:true}})
      if(!rfq)throw new RfqContractError('RFQ request not found',404)
      if(rfq.convertedOrderId)throw new RfqContractError(`This RFQ has already been converted to order ${rfq.convertedOrderNumber??''}`.trim())
      if(claimed.count!==1||rfq.status!=='awarded')throw new RfqContractError(`Cannot convert an RFQ with status "${rfq.status}"`)
      const address=await selectedShippingAddress(tx,buyerId,parsed.data.shippingAddressId,parsed.data.expectedShippingAddressRevision)
      const quotes=await tx.rfqQuotes.findMany({where:{rfqId:id,status:'accepted'},take:2})
      if(quotes.length!==1)throw new RfqContractError('This RFQ must have exactly one accepted quote before conversion.')
      const quote=quotes[0]
      const isBasket=isBasketMode(rfq.requestMode)||quote.offerMode==='basket'
      const lines=isBasket?(await resolveAcceptedBasket(tx,rfq,quote)).resolved:[await resolveLiveRfqOffer(tx,rfq,quote)]
      const totalAmount=quote.totalPrice
      const parents=new Map<string,{product:typeof lines[number]['product'];quantity:number;variantIds:string[]}>()
      for(const {offer,product,variant} of lines){
        const group=parents.get(product.id)??{product,quantity:0,variantIds:[]}
        group.quantity=roundQty(group.quantity+offer.quantity)
        if(variant){
          const stock=stockChange(variant.stockQuantity,-offer.quantity)
          const updated=await tx.productVariants.updateMany({where:{id:variant.id,productId:product.id,variantName:variant.variantName,variantValue:variant.variantValue,sku:variant.sku,stockQuantity:stock.matches},data:{stockQuantity:stock.next}})
          if(updated.count!==1)throw new RfqContractError('Insufficient or changed stock for the exact quoted variant.',409)
          group.variantIds.push(variant.id)
        }
        parents.set(product.id,group)
      }
      // Reserve the shared catalog parent only once, even for two distinct
      // variants. A later failure rolls the other stock writes back.
      for(const {product,quantity,variantIds} of parents.values()){
        const stock=stockChange(product.stockQuantity,-quantity),sold=stockChange(product.soldCount,quantity)
        const decremented=await tx.products.updateMany({where:{id:product.id,supplierId:quote.supplierId,isActive:true,isApproved:true,name:product.name,sku:product.sku,unit:product.unit,bundleSize:product.bundleSize,stockQuantity:stock.matches,soldCount:sold.matches,inventoryRevision:product.inventoryRevision,
          ...(variantIds.length?{AND:variantIds.map(v=>({variants:{some:{id:v}}}))}:{variants:{none:{}}})},
          data:{stockQuantity:stock.next,soldCount:sold.next,inventoryRevision:{increment:1}}})
        if(decremented.count!==1)throw new RfqContractError('Insufficient or changed stock for the exact quoted listing.',409)
      }
      const orderNumber='ORD-'+Date.now().toString(36).toUpperCase()+Math.random().toString(36).slice(2,6).toUpperCase()
      const order=await tx.orders.create({data:{buyerId,orderNumber,totalAmount,paymentStatus:'unpaid',shippingAddressId:address.id,shippingAddressSnapshot:buildAddressSnapshot(address)}})
      const subOrder=await tx.subOrders.create({data:{orderId:order.id,supplierId:quote.supplierId,subtotal:totalAmount,shippingCost:null,status:'pending'}})
      await tx.orderTracking.create({data:{subOrderId:subOrder.id,status:'pending',location:'Order placed',note:'Converted from an accepted quote — delivery costs agreed separately; payment and supplier confirmation pending.'}})
      // Preserve the accepted negotiated price, not current catalog/MOQ tier pricing.
      await tx.orderItems.createMany({data:lines.map(({offer})=>({subOrderId:subOrder.id,productId:offer.productId,variantId:offer.variantId,quantity:offer.quantity,unitPrice:offer.pricePerUnit,totalPrice:offer.totalPrice}))})
      const stamped=await tx.rfqRequests.updateMany({where:{id,buyerId,status:'awarded',convertedOrderId:null},data:{convertedOrderId:order.id,convertedOrderNumber:orderNumber}})
      if(stamped.count!==1)throw new RfqContractError('This RFQ has already been converted')
      await snapshotOrderFinancials(tx,order.id)
      await tx.auditLogs.create({data:{actorId:buyerId,action:'rfq_converted_to_order',entityType:'rfqRequests',entityId:id,metadata:JSON.stringify({quoteId:quote.id,revision:quote.revision,...(isBasket?{lines:lines.map(l=>l.offer)}:{offer:lines[0].offer}),before:{convertedOrderId:null,status:rfq.status},after:{convertedOrderId:order.id,convertedOrderNumber:orderNumber,shippingAgreedSeparately:true}})}})
      const stockAfter=await tx.products.findMany({where:{id:{in:[...parents.keys()]}},select:{id:true,stockQuantity:true,soldCount:true,unit:true,bundleSize:true}})
      return {order,subOrder,stockAfter,supplierId:quote.supplierId,offers:lines.map(l=>l.offer),isBasket}
    })
    const {order,subOrder,stockAfter,supplierId,offers,isBasket}=result
    const first=offers[0]
    void Promise.allSettled([
      broadcastRfqActivity(id,'rfq:converted'),
      broadcastToRoom(`seller:${supplierId}`,'order:new',{orderId:order.id,subOrderIds:[subOrder.id],itemCount:isBasket?offers.length:first.quantity,totalAmount:order.totalAmount,createdAt:order.createdAt.toISOString()}),
      ...stockAfter.map(({id:productId,...stock})=>broadcastToRoom(`product:${productId}`,'product:stock',{productId,...stock,inStock:stock.stockQuantity>0})),
    ])
    return NextResponse.json({success:true,data:{orderId:order.id,orderNumber:order.orderNumber,totalAmount:order.totalAmount,
      ...(isBasket?{lines:offers}:{quantity:first.quantity,unitPrice:first.pricePerUnit,productId:first.productId,variantId:first.variantId})}},{status:201})
  }catch(error){const known=shippingAddressError(error)||rfqErrorResponse(error);if(known)return known;console.error('RFQ convert-order POST error:',error);return NextResponse.json({error:'Internal server error'},{status:500})}
}
