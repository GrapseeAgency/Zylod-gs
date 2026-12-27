import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { db } from '@/lib/db'
import { acquireCheckoutKey,checkoutTransaction } from '@/lib/checkout-write'
import { roundQty } from '@/lib/product-contract'
import { resolveUnitPrice,PricingError } from '@/lib/wholesale-pricing'

export class ReorderError extends Error {constructor(message:string,public status=409){super(message)}}
const quantity=z.number().positive().max(10000).refine(n=>roundQty(n)===n,'Quantities support up to two decimals')
export const reorderSelection=z.array(z.object({orderItemId:z.string().min(1),quantity}).strict()).min(1).max(50)
export const reorderBody=z.discriminatedUnion('action',[
  z.object({action:z.literal('preview'),items:reorderSelection}).strict(),
  z.object({action:z.literal('add'),items:reorderSelection,reviewKey:z.string().regex(/^[0-9a-f]{64}$/),operationKey:z.string().uuid()}).strict(),
])
type Selection=z.infer<typeof reorderSelection>
const keyOf=(p:string,v:string|null)=>JSON.stringify([p,v])
const sorted=(items:Selection)=>[...items].sort((a,b)=>a.orderItemId.localeCompare(b.orderItemId))
const historicLine=z.object({id:z.string(),name:z.string(),productSku:z.string().nullable(),variantSku:z.string().nullable(),variant:z.string().nullable(),
  unit:z.string().min(1),baseUnit:z.string().min(1),bundleSize:z.number().positive().nullable(),quantity:z.number().positive(),unitPrice:z.number(),totalPrice:z.number()})
const historicSheet=z.object({version:z.literal(2),shipments:z.array(z.object({id:z.string(),supplierId:z.string(),items:z.array(historicLine)}))})
function parseSheet(raw:string|null){
  if(!raw)return null
  try{const result=historicSheet.safeParse(JSON.parse(raw));return result.success?result.data:null}catch{return null}
}
const money=(n:number)=>Math.round(n*100)/100

/** Read-only: do not create a cart just to show an old order. Cart prices are
 * resolved at the merged quantity, not taken from its receipt or RFQ. */
export async function previewReorder(tx:Prisma.TransactionClient,orderId:string,buyerId:string,selection?:Selection){
  const order=await tx.orders.findFirst({where:{id:orderId,buyerId},select:{id:true,orderNumber:true,financialSnapshot:true,subOrders:{
    select:{id:true,supplierId:true,items:{select:{id:true,productId:true,variantId:true,quantity:true,unitPrice:true,totalPrice:true}}}}}})
  if(!order)throw new ReorderError('Order not found',404)
  const all=new Map(order.subOrders.flatMap(s=>s.items.map(i=>[i.id,{item:i,shipment:s}] as const)))
  const items=sorted(selection??Array.from(all.values(),({item})=>({orderItemId:item.id,quantity:item.quantity})))
  if(!items.length)throw new ReorderError('This order contains no repeatable lines.')
  if(new Set(items.map(i=>i.orderItemId)).size!==items.length||items.some(i=>!all.has(i.orderItemId)))throw new ReorderError('Select each original order line at most once.',400)
  const carts=await tx.carts.findMany({where:{buyerId},take:2,select:{id:true,items:{select:{id:true,productId:true,variantId:true,quantity:true,supplierId:true}}}})
  if(carts.length>1)throw new ReorderError('This account has more than one cart. Reconcile the carts before repeating an order.')
  const cart=carts[0],ids=[...new Set(items.map(i=>all.get(i.orderItemId)!.item.productId))]
  const products=await tx.products.findMany({where:{id:{in:ids}},include:{variants:true}})
  const catalog=new Map(products.map(p=>[p.id,p])),sheet=parseSheet(order.financialSnapshot)
  const demand=new Map<string,number>(),skuCount=new Map<string,number>()
  for(const c of cart?.items??[])demand.set(c.productId,roundQty((demand.get(c.productId)??0)+c.quantity))
  for(const i of items){const line=all.get(i.orderItemId)!.item,k=keyOf(line.productId,line.variantId)
    demand.set(line.productId,roundQty((demand.get(line.productId)??0)+i.quantity));skuCount.set(k,(skuCount.get(k)??0)+1)}
  const lines=await Promise.all(items.map(async selected=>{
    const {item,shipment}=all.get(selected.orderItemId)!,p=catalog.get(item.productId),variant=p?.variants.find(v=>v.id===item.variantId)
    const matches=sheet?.shipments.filter(s=>s.id===shipment.id&&s.supplierId===shipment.supplierId).flatMap(s=>s.items.filter(l=>l.id===item.id))??[]
    const old=matches.length===1?matches[0]:null
    const existing=(cart?.items??[]).filter(c=>c.productId===item.productId&&c.variantId===item.variantId)
    const cartQuantity=existing.reduce((n,v)=>roundQty(n+v.quantity),0),mergedQuantity=roundQty(cartQuantity+selected.quantity)
    const pack=p&&p.bundleSize!=null&&p.bundleSize>1?p.bundleSize:null
    const current=p?{productId:p.id,variantId:item.variantId,supplierId:p.supplierId,name:p.name,productSku:p.sku||null,variantSku:variant?.sku||null,
      variant:variant?`${variant.variantName}: ${variant.variantValue}`:null,unit:pack?'bundle':p.unit,baseUnit:p.unit,bundleSize:pack,currency:p.currency,
      moq:p.moq,maxOrderQty:p.maxOrderQty,availableStock:Math.min(p.stockQuantity,variant?.stockQuantity??p.stockQuantity)}:null
    let issue:string|null=null,unitPrice:number|null=null,priceSource:string|null=null,previousCartLineTotal:number|null=cartQuantity?null:0
    if(!old||old.quantity!==item.quantity||old.unitPrice!==item.unitPrice||old.totalPrice!==item.totalPrice)issue='original_pack_not_verified'
    else if(!p||!current||!p.isActive||!p.isApproved)issue='listing_unavailable'
    else if(p.supplierId!==shipment.supplierId)issue='supplier_changed'
    else if((item.variantId&&!variant)||(!item.variantId&&p.variants.length>0)||old.variant!==current.variant||old.variantSku!==current.variantSku||old.productSku!==current.productSku||(!old.productSku&&!old.variantSku&&old.name!==current.name))issue='sku_or_variant_changed'
    else if(old.unit!==current.unit||old.baseUnit!==current.baseUnit||old.bundleSize!==current.bundleSize)issue='purchase_pack_changed'
    else if(current.currency!=='BDT')issue='unsupported_currency'
    else if((skuCount.get(keyOf(item.productId,item.variantId))??0)>1)issue='duplicate_selected_sku'
    else if(existing.length>1||existing.some(c=>c.supplierId!==p.supplierId||!Number.isFinite(c.quantity)||c.quantity<=0||Math.abs(roundQty(c.quantity)-c.quantity)>Math.min(1e-8,8*Number.EPSILON*Math.max(1,c.quantity))))issue='ambiguous_cart_line'
    else if(!quantity.safeParse(selected.quantity).success)issue='invalid_quantity'
    else if(selected.quantity<p.moq)issue='below_current_moq'
    else if(mergedQuantity>10000||(p.maxOrderQty!==null&&mergedQuantity>p.maxOrderQty))issue='above_current_maximum'
    else if(mergedQuantity>current.availableStock||(demand.get(p.id)??0)>p.stockQuantity)issue='insufficient_current_stock'
    else try{
      const resolved=await resolveUnitPrice(tx,p.id,mergedQuantity,variant??null)
      if(!Number.isFinite(resolved.unitPrice)||resolved.unitPrice<=0)throw new PricingError('INVALID_QUANTITY','Current catalog price cannot be verified')
      unitPrice=resolved.unitPrice;priceSource=resolved.priceSource
      if(cartQuantity>0){
        try{previousCartLineTotal=money(cartQuantity*(await resolveUnitPrice(tx,p.id,cartQuantity,variant??null)).unitPrice)}
        catch(e){if(!(e instanceof PricingError))throw e}
      }
    }catch(e){if(!(e instanceof PricingError))throw e;issue='pricing_unavailable'}
    const mergedCartLineTotal=unitPrice===null?null:money(mergedQuantity*unitPrice)
    return {orderItemId:item.id,productId:item.productId,variantId:item.variantId,selectedQuantity:selected.quantity,
      historical:old?{name:old.name,productSku:old.productSku,variantSku:old.variantSku,variant:old.variant,unit:old.unit,baseUnit:old.baseUnit,bundleSize:old.bundleSize,
        quantity:item.quantity,unitPrice:item.unitPrice,totalPrice:item.totalPrice}:null,
      current,cartQuantity,mergedQuantity,unitPrice,priceSource,previousCartLineTotal,mergedCartLineTotal,
      cartGoodsDelta:mergedCartLineTotal!==null&&previousCartLineTotal!==null?money(mergedCartLineTotal-previousCartLineTotal):null,issue}
  }))
  const ready=lines.length<=50&&lines.every(l=>!l.issue)
  const reviewKey=ready?createHash('sha256').update(JSON.stringify([order.id,buyerId,cart?.id??null,lines])).digest('hex'):null
  return {orderId:order.id,orderNumber:order.orderNumber,cartId:cart?.id??null,ready,reviewKey,lines,selectionLimit:50,currency:'BDT',
    pricingBasis:'current_catalog_before_checkout_discounts_or_shipping' as const}
}
type Add=Extract<z.infer<typeof reorderBody>,{action:'add'}>
type Receipt={orderId:string;cartId:string;items:{orderItemId:string;cartItemId:string;addedQuantity:number;cartQuantity:number;reviewedUnitPrice:number}[]}
async function duplicate(tx:Prisma.TransactionClient,orderId:string,buyerId:string,input:Add,selection:string){
  const old=await tx.cartReorderReceipts.findUnique({where:{buyerId_operationKey:{buyerId,operationKey:input.operationKey}}})
  if(!old)return null
  if(old.orderId!==orderId||old.reviewKey!==input.reviewKey||old.selection!==selection)throw new ReorderError('This operation key already belongs to a different confirmed reorder.')
  return {data:JSON.parse(old.result) as Receipt,replayed:true}
}
export async function addReviewedReorder(orderId:string,buyerId:string,input:Add){
  const selection=JSON.stringify(sorted(input.items)),release=await acquireCheckoutKey('reorder-cart:'+buyerId,'write')
  try{
    return await checkoutTransaction(true,async tx=>{
      const old=await duplicate(tx,orderId,buyerId,input,selection);if(old)return old
      const view=await previewReorder(tx,orderId,buyerId,input.items)
      if(!view.ready||view.reviewKey!==input.reviewKey)throw new ReorderError('The selected items, catalog prices or cart changed. Preview the current terms again.')
      const cartId=view.cartId??(await tx.carts.create({data:{buyerId}})).id
      const result:Receipt={orderId,cartId,items:[]}
      for(const l of view.lines){
        const existing=await tx.cartItems.findFirst({where:{cartId,productId:l.productId,variantId:l.variantId}})
        if(roundQty(existing?.quantity??0)!==l.cartQuantity)throw new ReorderError('Your cart changed. Review the current quantities.')
        let cartItemId=existing?.id
        if(existing){
          // Old bulk carts may contain a binary Float residual while Prisma
          // returns the canonical decimal. This tiny CAS window identifies
          // the reviewed prior balance only; it never raises a quantity limit.
          const tolerance=Math.min(1e-8,8*Number.EPSILON*Math.max(1,l.cartQuantity))
          const changed=await tx.cartItems.updateMany({where:{id:existing.id,cartId,quantity:{gte:l.cartQuantity-tolerance,lte:l.cartQuantity+tolerance},supplierId:l.current!.supplierId},data:{quantity:l.mergedQuantity}})
          if(changed.count!==1)throw new ReorderError('Your cart changed. Review the current quantities.')
        }else cartItemId=(await tx.cartItems.create({data:{cartId,productId:l.productId,variantId:l.variantId,supplierId:l.current!.supplierId,quantity:l.mergedQuantity}})).id
        result.items.push({orderItemId:l.orderItemId,cartItemId:cartItemId!,addedQuantity:l.selectedQuantity,cartQuantity:l.mergedQuantity,reviewedUnitPrice:l.unitPrice!})
      }
      await tx.cartReorderReceipts.create({data:{orderId,buyerId,operationKey:input.operationKey,reviewKey:input.reviewKey,selection,result:JSON.stringify(result)}})
      return {data:result,replayed:false}
    })
  }catch(e){
    // Cross-process receipt contention or a lost response: replay only the
    // exact stored operation. Never repeat an ambiguous mutation blindly.
    const old=await duplicate(db,orderId,buyerId,input,selection);if(old)return old;throw e
  }finally{release()}
}
