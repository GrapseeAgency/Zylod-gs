import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authenticateRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { snapshotOrderFinancials } from '@/lib/order-financials'
import { buildAddressSnapshot } from '@/lib/addresses'
import { resolveLiveRfqOffer } from '@/lib/rfq-live-offer'
import { rfqErrorResponse, rfqTransaction, RfqContractError } from '@/lib/rfq-write'

const RATE_LIMIT={limit:20,windowMs:60_000}
const convertSchema=z.object({shippingAddressId:z.string().min(1,'Choose a delivery address'),shippingAgreedSeparately:z.literal(true,{message:'Confirm delivery costs will be agreed separately'})}).strict()

/** Convert exactly one accepted negotiated SKU into one unpaid order. Product,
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
      const address=await tx.addresses.findFirst({where:{id:parsed.data.shippingAddressId,userId:buyerId}})
      if(!address)throw new RfqContractError('Choose a shipping address that belongs to your account',400)
      const quotes=await tx.rfqQuotes.findMany({where:{rfqId:id,status:'accepted'},take:2})
      if(quotes.length!==1)throw new RfqContractError('This RFQ must have exactly one accepted quote before conversion.')
      const quote=quotes[0],{offer,product,variant}=await resolveLiveRfqOffer(tx,rfq,quote)
      const quantity=offer.quantity,totalAmount=offer.totalPrice
      if(variant){
        const updated=await tx.productVariants.updateMany({where:{id:variant.id,productId:product.id,variantName:variant.variantName,variantValue:variant.variantValue,sku:variant.sku,stockQuantity:{gte:quantity}},data:{stockQuantity:{decrement:quantity}}})
        if(updated.count!==1)throw new RfqContractError('Insufficient or changed stock for the exact quoted variant.',409,(await tx.productVariants.findUnique({where:{id:variant.id},select:{stockQuantity:true}}))?.stockQuantity??0)
      }
      // Guard both identity and aggregate, including whether a nonvariant SKU
      // acquired variants since negotiation. Variant stock rolls back on failure.
      const decremented=await tx.products.updateMany({where:{id:product.id,supplierId:quote.supplierId,isActive:true,isApproved:true,name:product.name,sku:product.sku,unit:product.unit,bundleSize:product.bundleSize,stockQuantity:{gte:quantity},variants:variant?{some:{id:variant.id}}:{none:{}}},data:{stockQuantity:{decrement:quantity},soldCount:{increment:quantity},inventoryRevision:{increment:1}}})
      if(decremented.count!==1)throw new RfqContractError('Insufficient or changed stock for the exact quoted listing.',409,(await tx.products.findUnique({where:{id:product.id},select:{stockQuantity:true}}))?.stockQuantity??0)
      const orderNumber='ORD-'+Date.now().toString(36).toUpperCase()+Math.random().toString(36).slice(2,6).toUpperCase()
      const order=await tx.orders.create({data:{buyerId,orderNumber,totalAmount,paymentStatus:'unpaid',shippingAddressId:address.id,shippingAddressSnapshot:buildAddressSnapshot(address)}})
      const subOrder=await tx.subOrders.create({data:{orderId:order.id,supplierId:quote.supplierId,subtotal:totalAmount,shippingCost:null,status:'pending'}})
      await tx.orderTracking.create({data:{subOrderId:subOrder.id,status:'pending',location:'Order placed',note:'Converted from an accepted quote — delivery costs agreed separately; payment and supplier confirmation pending.'}})
      // Preserve the accepted negotiated price, not current catalog/MOQ tier pricing.
      await tx.orderItems.create({data:{subOrderId:subOrder.id,productId:product.id,variantId:variant?.id??null,quantity,unitPrice:quote.pricePerUnit,totalPrice:totalAmount}})
      const stamped=await tx.rfqRequests.updateMany({where:{id,buyerId,status:'awarded',convertedOrderId:null},data:{convertedOrderId:order.id,convertedOrderNumber:orderNumber}})
      if(stamped.count!==1)throw new RfqContractError('This RFQ has already been converted')
      await snapshotOrderFinancials(tx,order.id)
      await tx.auditLogs.create({data:{actorId:buyerId,action:'rfq_converted_to_order',entityType:'rfqRequests',entityId:id,metadata:JSON.stringify({quoteId:quote.id,revision:quote.revision,offer,before:{convertedOrderId:null,status:rfq.status},after:{convertedOrderId:order.id,convertedOrderNumber:orderNumber,shippingAgreedSeparately:true}})}})
      const stockAfter=await tx.products.findUnique({where:{id:product.id},select:{stockQuantity:true,soldCount:true,unit:true,bundleSize:true}})
      return {order,subOrder,stockAfter,productId:product.id,supplierId:quote.supplierId,offer}
    })
    const {order,subOrder,stockAfter,productId,supplierId,offer}=result
    void Promise.allSettled([broadcastToRoom(`rfq:${id}`,'rfq:converted',{rfqId:id,orderId:order.id,orderNumber:order.orderNumber,totalAmount:offer.totalPrice}),broadcastToRoom(`seller:${supplierId}`,'order:new',{orderId:order.id,subOrderIds:[subOrder.id],itemCount:offer.quantity,totalAmount:offer.totalPrice,createdAt:order.createdAt.toISOString()}),...(stockAfter?[broadcastToRoom(`product:${productId}`,'product:stock',{productId,...stockAfter,inStock:stockAfter.stockQuantity>0})]:[])])
    return NextResponse.json({success:true,data:{orderId:order.id,orderNumber:order.orderNumber,totalAmount:offer.totalPrice,quantity:offer.quantity,unitPrice:offer.pricePerUnit,productId,variantId:offer.variantId}},{status:201})
  }catch(error){const known=rfqErrorResponse(error);if(known)return known;console.error('RFQ convert-order POST error:',error);return NextResponse.json({error:'Internal server error'},{status:500})}
}
