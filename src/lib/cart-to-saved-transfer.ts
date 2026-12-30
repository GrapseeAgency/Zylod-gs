import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {acquireCheckoutKey,checkoutTransaction} from '@/lib/checkout-write'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {SavedCartError} from '@/lib/saved-cart-transfer'

const recordId=(id:string)=>'cart-to-saved:'+id
const error=(status:number,code:string,message:string):never=>{throw new SavedCartError(status,code,message)}
const sum=(a:number,b:number)=>{
  const total=Math.round(a*100)+Math.round(b*100)
  if(!Number.isSafeInteger(total))return null
  const result=total/100
  return exactPurchaseQuantity(result)!==null&&Math.round(result*100)===total?result:null
}

async function read(tx:Prisma.TransactionClient,buyerId:string,id:string){
  const row=await tx.cartItems.findFirst({where:{id,cart:{buyerId}},select:{id:true,cartId:true,productId:true,variantId:true,quantity:true,supplierId:true,
    product:{select:{id:true,sku:true,name:true,unit:true,bundleSize:true,supplierId:true,isActive:true,isApproved:true,variants:{select:{id:true,variantName:true,variantValue:true,sku:true}}}}}})
  if(!row)throw new SavedCartError(404,'CART_LINE_NOT_FOUND','This line is no longer in your cart.')
  const p=row.product,v=p.variants.find(o=>o.id===row.variantId)
  const shelf=await tx.savedForLater.findUnique({where:{userId_productId:{userId:buyerId,productId:row.productId}},select:{id:true,variantId:true,quantity:true}})
  const same=!shelf||shelf.variantId===row.variantId
  const qty=exactPurchaseQuantity(row.quantity),before=shelf?exactPurchaseQuantity(shelf.quantity):0
  const total=qty!==null&&before!==null&&same?sum(qty,before):null
  let reason:string|null=null
  if(!p.isActive||!p.isApproved)reason='This listing is no longer available. Your cart was not changed.'
  else if(!isUsableReviewedPurchaseBasis(p))reason='The current purchasing unit or pack is unavailable. Your cart was not changed.'
  else if(row.supplierId!==p.supplierId || (row.variantId&&!v)||(!row.variantId&&p.variants.length))reason='The supplier or exact option for this cart line is unavailable. Your cart was not changed.'
  else if(!same)reason='A different option is already saved for this listing. Neither selection was changed.'
  else if(total===null)reason='The quantities cannot be combined exactly. Neither selection was changed.'
  const data={cartItemId:id,cartId:row.cartId,productId:row.productId,productName:p.name,productSku:p.sku,supplierId:row.supplierId,variantId:row.variantId,
    variantName:v?.variantName??null,variantValue:v?.variantValue??null,variantSku:v?.sku??null,unit:p.unit,bundleSize:p.bundleSize,purchasingUnit:reviewedPurchaseUnitLabel(p),
    cartQuantity:row.quantity,existingSavedItemId:shelf?.id??null,existingSavedVariantId:shelf?.variantId??null,previousSavedQuantity:shelf?.quantity??0,resultingSavedQuantity:total,ready:!reason,reason}
  return {...data,reviewKey:data.ready?createHash('sha256').update(JSON.stringify(data)).digest('hex'):null}
}

type Receipt={cartItemId:string;cartId:string;savedItemId:string;productId:string;variantId:string|null;movedQuantity:number;previousSavedQuantity:number;
  resultingSavedQuantity:number;unit:string;bundleSize:number|null;reviewKey:string}

export const previewCartToSaved=(buyerId:string,id:string)=>read(db,buyerId,id)
export async function confirmCartToSaved(buyerId:string,id:string,key:string){
  const release=await acquireCheckoutKey(buyerId,recordId(id))
  try{return await checkoutTransaction(true,async tx=>{
    await tx.$executeRaw`UPDATE cartItems SET quantity=quantity WHERE id=${id} AND cartId IN (SELECT id FROM carts WHERE buyerId=${buyerId})`
    const prior=await tx.auditLogs.findFirst({where:{id:recordId(id),actorId:buyerId,action:'cart_line_saved_for_later',entityType:'cartItems',entityId:id},select:{metadata:true}})
    if(prior){
      const receipt:Receipt=JSON.parse(prior.metadata??'null')
      if(!receipt||receipt.reviewKey!==key)return error(409,'CART_SAVE_REVIEW_CHANGED','This cart line was already saved with a different review.')
      return {data:receipt,replayed:true}
    }
    const r=await read(tx,buyerId,id)
    if(!r.ready||r.reviewKey!==key||r.resultingSavedQuantity===null)return error(409,'CART_SAVE_REVIEW_CHANGED','Your cart, saved quantity or listing changed. Review again; neither selection was changed.')
    const attrs={quantity:r.resultingSavedQuantity,movedFrom:'cart'}
    const saved=r.existingSavedItemId?await tx.savedForLater.update({where:{id:r.existingSavedItemId},data:attrs,select:{id:true}}):
      await tx.savedForLater.create({data:{...attrs,userId:buyerId,productId:r.productId,variantId:r.variantId},select:{id:true}})
    const removed=await tx.cartItems.deleteMany({where:{id,cartId:r.cartId,quantity:r.cartQuantity,variantId:r.variantId,productId:r.productId}})
    if(removed.count!==1)return error(409,'CART_SAVE_REVIEW_CHANGED','The cart line changed. Review the current quantities again.')
    const receipt:Receipt={cartItemId:id,cartId:r.cartId,savedItemId:saved.id,productId:r.productId,variantId:r.variantId,movedQuantity:r.cartQuantity,
      previousSavedQuantity:r.previousSavedQuantity,resultingSavedQuantity:r.resultingSavedQuantity,unit:r.unit,bundleSize:r.bundleSize,reviewKey:key}
    await tx.auditLogs.create({data:{id:recordId(id),actorId:buyerId,action:'cart_line_saved_for_later',entityType:'cartItems',entityId:id,metadata:JSON.stringify(receipt)}})
    return {data:receipt,replayed:false}
  })}finally{release()}
}
