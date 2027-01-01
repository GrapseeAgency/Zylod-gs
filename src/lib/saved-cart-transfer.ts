import {exactOrdinaryAmounts} from '@/lib/ordinary-settlement'
import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { acquireCheckoutKey, checkoutTransaction } from '@/lib/checkout-write'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { isUsableReviewedPurchaseBasis, reviewedPurchaseUnitLabel } from '@/lib/purchase-basis-precondition'
import { resolveUnitPrice, PricingError } from '@/lib/wholesale-pricing'
import { roundQty } from '@/lib/product-contract'

export class SavedCartError extends Error {
  constructor(public status:number, public code:string, message:string){super(message)}
}
const fail=(status:number,code:string,msg:string):never=>{throw new SavedCartError(status,code,msg)}
const receiptId=(id:string)=>'saved-to-cart:'+id
type Receipt={savedItemId:string;productId:string;variantId:string|null;savedQuantity:number;addedQuantity:number;previousCartQuantity:number;cartQuantity:number;
  currentUnitPrice:number;cartLineGoods:number;cartId:string;cartItemId:string;unit:string;bundleSize:number|null;reviewKey:string}

export async function previewSavedMove(tx:Prisma.TransactionClient,buyerId:string,id:string,requested?:number){
  const row=await tx.savedForLater.findFirst({where:{id,userId:buyerId},include:{product:{select:{id:true,name:true,sku:true,isActive:true,isApproved:true,
    supplierId:true,stockQuantity:true,basePrice:true,currency:true,unit:true,bundleSize:true,moq:true,maxOrderQty:true,
    variants:{select:{id:true,productId:true,variantName:true,variantValue:true,sku:true,stockQuantity:true,priceOverride:true}}}}}})
  if(!row)throw new SavedCartError(404,'SAVED_NOT_FOUND','This saved item is no longer here.')
  const p=row.product,qty=requested??row.quantity,current=p.isActive&&p.isApproved
  const v=row.variantId?p.variants.find(o=>o.id===row.variantId):null
  const cart=await tx.carts.findFirst({where:{buyerId},orderBy:{createdAt:'asc'},select:{id:true}})
  const line=cart?await tx.cartItems.findFirst({where:{cartId:cart.id,productId:p.id,variantId:row.variantId},select:{id:true,quantity:true,supplierId:true}}):null
  const previous=line?.quantity??0,merged=roundQty(previous+qty)
  const available=current?Math.min(p.stockQuantity,v?.stockQuantity??p.stockQuantity):null
  let reason:string|null=null, price:number|null=null
  if(!current)reason='This listing is no longer available.'
  else if(p.currency!=='BDT'||!isUsableReviewedPurchaseBasis(p))reason='The current purchasing unit or currency is unsupported. Review the listing.'
  else if(row.variantId&&!v)reason='The saved option is no longer available. No substitute was selected.'
  else if(!row.variantId&&p.variants.length)reason='This saved item has no selected option. Choose a specific option on the listing.'
  else if(exactPurchaseQuantity(qty)===null)reason='Review the saved quantity. Enter a positive quantity with up to two decimal places.'
  else if(qty<p.moq)reason='The requested quantity is below the current minimum. Review it explicitly.'
  else if(exactPurchaseQuantity(merged)===null||merged>10000||(p.maxOrderQty!=null&&merged>p.maxOrderQty))reason='The combined cart quantity exceeds the allowed maximum.'
  else if(available===null||!Number.isFinite(available)||merged>available)reason='The combined cart quantity exceeds current stock for this exact item.'
  else if(line&&line.supplierId!==p.supplierId)reason='The supplier for the existing cart line changed. Review the cart first.'
  if(!reason){
    try{price=(await resolveUnitPrice(tx,p.id,merged,v)).unitPrice;if(exactPurchaseQuantity(price)===null){price=null;reason='Current price unavailable.'}}
    catch(error){if(error instanceof PricingError)reason=error.message;else throw error}
  }
  const goods=price===null?null:exactOrdinaryAmounts([{unitPrice:price,quantity:merged}])?.payable??null
  if(!reason&&goods===null)reason='Combined cart value cannot be recorded exactly.'
  const state={savedItemId:row.id,productId:p.id,productName:current?p.name:null,supplierId:p.supplierId,productSku:current?p.sku:null,
    variantId:row.variantId,variantName:current?v?.variantName??null:null,variantValue:current?v?.variantValue??null:null,variantSku:current?v?.sku??null:null,
    savedQuantity:row.quantity,requestedQuantity:qty,unit:current?p.unit:null,bundleSize:current?p.bundleSize:null,purchasingUnit:current?reviewedPurchaseUnitLabel(p):null,
    currency:current?p.currency:null,moq:current?p.moq:null,maxOrderQty:current?p.maxOrderQty:null,availableStock:available,previousCartQuantity:previous,
    cartQuantity:merged,currentUnitPrice:price,cartLineGoods:goods,ready:reason===null,reason}
  const key=state.ready?createHash('sha256').update(JSON.stringify([state,cart?.id??null,line?.id??null])).digest('hex'):null
  return {data:{...state,reviewKey:key},cartId:cart?.id??null,cartItemId:line?.id??null}
}

export async function moveSavedToCart(buyerId:string,id:string,reviewKey:string,requested?:number){
  const release=await acquireCheckoutKey(buyerId,receiptId(id))
  try{return await checkoutTransaction(true,async tx=>{
    // A harmless SQLite writer acquisition comes before reading the receipt or
    // cart, so independent requests cannot both observe an unclaimed item.
    await tx.$executeRaw`UPDATE savedForLater SET quantity=quantity WHERE id=${id} AND userId=${buyerId}`
    const prior=await tx.auditLogs.findFirst({where:{id:receiptId(id),actorId:buyerId,action:'saved_item_moved_to_cart',entityType:'savedForLater',entityId:id},select:{metadata:true}})
    if(prior){
      const receipt:Receipt=JSON.parse(prior.metadata??'null')
      if(!receipt||receipt.reviewKey!==reviewKey||(requested!==undefined&&requested!==receipt.addedQuantity))return fail(409,'SAVED_REVIEW_CHANGED','This saved item was already moved with different terms.')
      return {data:receipt,replayed:true}
    }
    const view=await previewSavedMove(tx,buyerId,id,requested),r=view.data
    if(!r.ready||r.reviewKey!==reviewKey||r.currentUnitPrice===null||r.cartLineGoods===null||!r.unit)return fail(409,'SAVED_REVIEW_CHANGED','The saved selection, current listing or cart changed. Review again; your saved item was kept.')
    const cid=view.cartId??(await tx.carts.create({data:{buyerId},select:{id:true}})).id
    const line=view.cartItemId?await tx.cartItems.update({where:{id:view.cartItemId},data:{quantity:r.cartQuantity},select:{id:true}}):
      await tx.cartItems.create({data:{cartId:cid,productId:r.productId,variantId:r.variantId,supplierId:r.supplierId,quantity:r.cartQuantity},select:{id:true}})
    const removed=await tx.savedForLater.deleteMany({where:{id,userId:buyerId,productId:r.productId,variantId:r.variantId}})
    if(removed.count!==1)return fail(409,'SAVED_REVIEW_CHANGED','This saved item changed before it was moved.')
    const receipt:Receipt={savedItemId:id,productId:r.productId,variantId:r.variantId,savedQuantity:r.savedQuantity,addedQuantity:r.requestedQuantity,
      previousCartQuantity:r.previousCartQuantity,cartQuantity:r.cartQuantity,currentUnitPrice:r.currentUnitPrice,cartLineGoods:r.cartLineGoods,cartId:cid,cartItemId:line.id,
      unit:r.unit,bundleSize:r.bundleSize,reviewKey}
    await tx.auditLogs.create({data:{id:receiptId(id),actorId:buyerId,action:'saved_item_moved_to_cart',entityType:'savedForLater',entityId:id,metadata:JSON.stringify(receipt)}})
    return {data:receipt,replayed:false}
  })}finally{release()}
}
export const getSavedCartPreview=async(buyerId:string,id:string,requested?:number)=>(await previewSavedMove(db,buyerId,id,requested)).data
