import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
import {resolveUnitPrice,PricingError} from './wholesale-pricing'
import {isReviewedOrdinaryUnitPrice} from './ordinary-price-precondition'
import {exactOrdinaryAmounts} from './ordinary-settlement'
import {db} from './db'

const select={product:{include:{priceTiers:true}},variant:true} as const
type Line=Prisma.cartItemsGetPayload<{include:typeof select}>
type Price={unitPrice:number;priceSource:string;appliedTierId:string|null}
const digest=(a:unknown)=>createHash('sha256').update(JSON.stringify(a)).digest('hex')
export function cartLineVersion(item:Line,price:Price){
 const p=item.product,v=item.variant
 const tiers=[...p.priceTiers].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(t=>[t.id,t.minQty,t.maxQty,t.pricePerUnit])
 return 'cart1:'+digest([item.id,item.productId,item.supplierId,item.variantId,item.quantity,p.supplierId,p.name,p.sku,p.unit,p.bundleSize,p.currency,p.moq,p.maxOrderQty,p.stockQuantity,p.basePrice,
   p.isActive,p.isApproved,v?[v.id,v.productId,v.variantName,v.variantValue,v.sku,v.priceOverride,v.stockQuantity]:null,tiers,price.unitPrice,price.priceSource,price.appliedTierId])
}
export class CartReviewError extends Error{constructor(readonly status:number,readonly code:string,message:string){super(message)}}
const changed=()=>new CartReviewError(409,'cart_line_changed','Your cart line or its terms changed. Review the current item before updating its quantity.')
export async function quantityQuote(tx:Prisma.TransactionClient,buyerId:string,itemId:string,quantity:number,expected?:string){
 const item=await tx.cartItems.findFirst({where:{id:itemId,cart:{buyerId}},include:select})
 if(!item)throw expected?changed():new CartReviewError(404,'cart_item_not_found','Cart item not found.')
 const {product,variant}=item
 if(!product.isActive||!product.isApproved||product.supplierId!==item.supplierId||item.variantId&&!variant
   ||(!item.variantId && await tx.productVariants.findFirst({where:{productId:item.productId},select:{id:true}})))throw changed()
 let previous:Awaited<ReturnType<typeof resolveUnitPrice>>
 try{previous=await resolveUnitPrice(tx,item.productId,item.quantity,variant)}catch(e){if(expected && e instanceof PricingError)throw changed();throw e}
 if(!isReviewedOrdinaryUnitPrice(previous.unitPrice))throw new CartReviewError(409,'cart_line_changed','The original cart price is unavailable.')
 const reviewedLineRevision=cartLineVersion(item,previous)
 if(expected && reviewedLineRevision!==expected)throw changed()
 if(quantity>Math.min(product.stockQuantity,variant?.stockQuantity??product.stockQuantity))
  throw new CartReviewError(409,'insufficient_stock','Requested quantity exceeds stock for this exact option.')
 const target=await resolveUnitPrice(tx,item.productId,quantity,variant)
 if(!isReviewedOrdinaryUnitPrice(target.unitPrice))throw new CartReviewError(409,'cart_line_changed','The target cart price is unavailable.')
 const exact=exactOrdinaryAmounts([{quantity,unitPrice:target.unitPrice}])
 return {cartItemId:itemId,productId:item.productId,supplierId:item.supplierId,variantId:item.variantId,productName:product.name,productSku:product.sku,
  variantName:variant?.variantName??null,variantValue:variant?.variantValue??null,variantSku:variant?.sku??null,
  unit:product.unit,bundleSize:product.bundleSize,currency:target.currency,previousQuantity:item.quantity,previousUnitPrice:previous.unitPrice,
  quantity,unitPrice:target.unitPrice,priceSource:target.priceSource,appliedTierId:target.appliedTierId,lineGoodsAmount:exact?.raw??quantity*target.unitPrice,
  moq:product.moq,maxOrderQty:product.maxOrderQty,stockQuantity:Math.min(product.stockQuantity,variant?.stockQuantity??product.stockQuantity),reviewedLineRevision}
}
export type QtyIntent={itemId:string;expectedLineRevision:string;expectedQuantity:number;quantity:number;expectedUnitPrice:number;currency:'BDT'}
const logId=(userId:string,key:string)=>'cart-quantity-v1-'+digest([userId,key])
const hash=(i:QtyIntent)=>digest([1,i.itemId,i.expectedLineRevision,i.expectedQuantity,i.quantity,i.expectedUnitPrice,i.currency])
type Receipt=Awaited<ReturnType<typeof quantityQuote>>&{appliedAt:string}
export async function priorQty(client:Pick<Prisma.TransactionClient,'auditLogs'>,userId:string,key:string,intent:QtyIntent):Promise<Receipt|null>{
 const row=await client.auditLogs.findUnique({where:{id:logId(userId,key)},select:{actorId:true,action:true,entityId:true,metadata:true}})
 if(!row)return null
 let m;try{m=JSON.parse(row.metadata??'')}catch{}
 if(row.actorId!==userId||row.action!=='cart_quantity_filed'||m?.version!==1||!m.receipt||m.receipt.cartItemId!==row.entityId||typeof m.fingerprint!=='string')throw new CartReviewError(409,'filing_unavailable','Earlier cart receipt cannot be verified.')
 if(m.fingerprint!==hash(intent))throw new CartReviewError(409,'filing_changed','This key already records another cart edit.')
 return m.receipt
}
export const historicalQty=(userId:string,key:string,intent:QtyIntent)=>priorQty(db,userId,key,intent)
export async function fileQuantity(tx:Prisma.TransactionClient,userId:string,key:string,intent:QtyIntent){
 const prior=await priorQty(tx,userId,key,intent);if(prior)return {data:prior,replayed:true}
 const quote=await quantityQuote(tx,userId,intent.itemId,intent.quantity,intent.expectedLineRevision)
 if(quote.previousQuantity!==intent.expectedQuantity || quote.unitPrice!==intent.expectedUnitPrice || quote.currency!==intent.currency)throw changed()
 const written=await tx.cartItems.updateMany({where:{id:quote.cartItemId,quantity:quote.previousQuantity,cart:{buyerId:userId}},data:{quantity:quote.quantity}})
 if(written.count!==1)throw changed()
 const data={...quote,appliedAt:new Date().toISOString()}
 await tx.auditLogs.create({data:{id:logId(userId,key),actorId:userId,action:'cart_quantity_filed',entityType:'cartItems',entityId:quote.cartItemId,metadata:JSON.stringify({version:1,fingerprint:hash(intent),receipt:data})}})
 return {data,replayed:false}
}
