import type {Prisma} from '@prisma/client'
import {db} from './db'
import {stockHash,stockId,stockOwner,StockIssue} from './owned-stock-register'
import {applyCancellation,cancelCharge,CancelGuardError,ConcurrentCancelError} from './order-cancellation-transaction'
import {inventoryChange,inventorySteps,InventoryGridError} from './inventory-quantity-grid'
import {originalPickingIdentity,recordedOrderPickingIndex} from './order-picking-identity'
import {purchaseBasisForOrderItem,recordedOrderPurchaseBases,restorationBasisConflict} from './order-restoration-basis'
import {persistNotification} from './notifications'
import {notifyBackInStock,notifyVariantBackInStock} from './stock-alerts'
type Tx=Prisma.TransactionClient
function input(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new StockIssue(400,'INVALID_SELLER_CANCEL')
 const b=raw as Record<string,unknown>
 if(!stockId(b.orderId)||!stockId(b.shipmentId)||typeof b.reason!=='string'||b.reason.trim().length<3||b.reason.trim().length>500)throw new StockIssue(400,'INVALID_SELLER_CANCEL')
 return {orderId:b.orderId,shipmentId:b.shipmentId,reason:b.reason.trim()}
}
const stamp=(owner:string,key:string)=>'seller-cancel-'+stockHash([owner,key])
export async function originalSellerCancel(owner:string,key:string,c:Pick<Tx,'auditLogs'>=db){
 const a=await c.auditLogs.findFirst({where:{id:stamp(owner,key),actorId:owner,action:'seller_shipment_cancel_original',entityType:'subOrders'},select:{entityId:true,metadata:true}})
 if(!a)return null
 const d=JSON.parse(a.metadata??'null');if(d?.ownerId!==owner||d.shipmentId!==a.entityId||d.source!=='seller_cancellation_original')throw new StockIssue(503,'CANCELLATION_ORIGINAL_UNAVAILABLE')
 return d
}
async function prepared(tx:Tx,owner:string,i:ReturnType<typeof input>){
 const shop=await stockOwner(tx,owner),s=await tx.subOrders.findFirst({where:{id:i.shipmentId,orderId:i.orderId,supplierId:shop.id},include:{items:{orderBy:{id:'asc'}},order:{select:{id:true,buyerId:true,orderNumber:true,totalAmount:true,paymentStatus:true,financialSnapshot:true,subOrders:{select:{id:true,status:true,subtotal:true,shippingCost:true}},payments:{select:{status:true,transactionId:true}}}}}})
 if(!s)throw new StockIssue(404,'SHIPMENT_NOT_FOUND')
 if(!['pending','confirmed'].includes(s.status))throw new StockIssue(409,'CANCELLATION_REQUIRES_PREPACK')
 const o=s.order
 if(o.paymentStatus!=='unpaid'||o.payments.some(p=>!['pending','failed'].includes(p.status))||await tx.escrowAccounts.count({where:{orderId:o.id}})||await tx.refunds.count({where:{orderId:o.id}})||await tx.walletTransactions.count({where:{type:{in:['payment','refund']},relatedEntityId:o.id}}))throw new StockIssue(409,'FINANCIAL_RECONCILIATION_REQUIRED')
 if(o.payments.some(p=>p.status==='pending'&&p.transactionId))throw new StockIssue(409,'PAYMENT_CLAIM_PENDING')
 let charge
 try{charge=cancelCharge(o,[s.id])}catch(e){if(e instanceof CancelGuardError)throw new StockIssue(409,'CHARGE_ALLOCATION_UNCONFIRMED');throw e}
 if(!s.items.length)throw new StockIssue(409,'ORIGINAL_INVENTORY_UNCONFIRMED')
 const picking=recordedOrderPickingIndex(o.financialSnapshot),bases=recordedOrderPurchaseBases(o.financialSnapshot)
 const conflict=await restorationBasisConflict(tx,o.financialSnapshot,s.items);if(conflict)throw new StockIssue(409,'PURCHASE_BASIS_CHANGED')
 const goods=await tx.products.findMany({where:{id:{in:s.items.map(l=>l.productId)},supplierId:shop.id},select:{id:true,inventoryRevision:true,stockQuantity:true,soldCount:true,unit:true,bundleSize:true,variants:{select:{id:true,stockQuantity:true}}}})
 const plans:{lineId:string;productId:string;variantId:string|null;originalPicking:NonNullable<ReturnType<typeof originalPickingIdentity>>;purchaseBasis:NonNullable<ReturnType<typeof purchaseBasisForOrderItem>>;quantity:number;productBefore:number;productAfter:number;optionBefore:number|null;optionAfter:number|null;soldBefore:number;soldAfter:number;inventoryRevision:number}[]=[]
 try{for(const g of goods)if(g.variants.length&&inventorySteps(g.stockQuantity)!==g.variants.reduce((n,v)=>n+inventorySteps(v.stockQuantity),0))throw new StockIssue(409,'INVENTORY_COUNTERS_UNCONFIRMED')
  for(const l of s.items){
   const id=originalPickingIdentity(picking,s,l),basis=purchaseBasisForOrderItem(bases,l.id,l.quantity),g=goods.find(p=>p.id===l.productId),v=l.variantId?g?.variants.find(v=>v.id===l.variantId):null
   if(!id||!basis||!g||!Number.isFinite(l.quantity)||l.quantity<=0||l.variantId&&(!v||id.optionEvidence!=='recorded_option')||!l.variantId&&(id.optionEvidence!=='listing_only'||g.variants.length>0))throw new StockIssue(409,'ORIGINAL_INVENTORY_UNCONFIRMED')
   const productBefore=g.stockQuantity,productAfter=inventoryChange(productBefore,l.quantity).next,optionBefore=v?.stockQuantity??null,optionAfter=v?inventoryChange(v.stockQuantity,l.quantity).next:null,soldBefore=g.soldCount,soldAfter=inventoryChange(soldBefore,-l.quantity).next
   plans.push({lineId:l.id,productId:l.productId,variantId:l.variantId,originalPicking:id,purchaseBasis:basis,quantity:l.quantity,productBefore,productAfter,optionBefore,optionAfter,soldBefore,soldAfter,inventoryRevision:g.inventoryRevision})
   g.stockQuantity=productAfter;g.soldCount=soldAfter;g.inventoryRevision++;if(v&&optionAfter!==null)v.stockQuantity=optionAfter
  }
 }catch(e){if(e instanceof InventoryGridError)throw new StockIssue(409,'INVENTORY_COUNTERS_UNCONFIRMED');throw e}
 const activeAssignments=await tx.deliveryAssignments.findMany({where:{subOrderId:s.id,status:'active'},orderBy:{id:'asc'},select:{id:true}})
 const pendingCount=o.payments.filter(p=>p.status==='pending').length
 const result={ownerId:owner,supplierProfileId:shop.id,source:'seller_cancellation_review',shipmentId:s.id,orderId:o.id,orderNumber:o.orderNumber,from:s.status,reason:i.reason,stockRestorations:plans,sellerGoodsSubtotal:s.subtotal,sellerRecordedFreight:s.shippingCost,orderChargeReduction:Math.round((o.totalAmount-charge.totalAfter)*100)/100,pendingInstructionEffect:pendingCount===0?'none':charge.isFullCancel?'close_unpaid_instructions':'reduce_unpaid_instructions',activeAssignmentsClosed:activeAssignments.length,refundIssued:false,transferInitiated:false,buyerAcceptanceRecorded:false}
 // Bind actual state including parent charges and assignments without disclosing a mixed basket.
 return {review:{...result,reviewRevision:stockHash([result,s.updatedAt.toISOString(),charge.totalAfter,pendingCount,activeAssignments])},buyer:o.buyerId}
}
export async function reviewSellerCancel(owner:string,body:unknown){return db.$transaction(async tx=>(await prepared(tx,owner,input(body))).review)}
export async function fileSellerCancel(owner:string,key:string,body:unknown){
 const i=input(body),b=body as Record<string,unknown>
 if(b.confirmCancel!==true||typeof b.reviewRevision!=='string')throw new StockIssue(428,'REVIEW_EXACT_CANCELLATION')
 const result=await db.$transaction(async tx=>{
  if(await originalSellerCancel(owner,key,tx))throw new StockIssue(409,'READ_CANCELLATION_ORIGINAL')
  const {review:v,buyer}=await prepared(tx,owner,i)
  if(v.reviewRevision!==b.reviewRevision)throw new StockIssue(409,'CANCELLATION_REVIEW_CHANGED')
  const applied=await applyCancellation(tx,i.orderId,[i.shipmentId],{kind:'seller',actor:owner,shop:v.supplierProfileId,reason:i.reason})
  if(applied.itemsRestored!==v.stockRestorations.length||Math.round((applied.totalBefore-applied.totalAfter)*100)/100!==v.orderChargeReduction)throw new StockIssue(409,'CANCELLATION_REVIEW_CHANGED')
  const when=new Date(),ev=await tx.orderTracking.create({data:{subOrderId:i.shipmentId,status:'cancelled',note:'Seller cancelled: '+i.reason,trackedAt:when}})
  const n=await persistNotification(tx,{userId:buyer,type:'order',title:'বিক্রেতা চালান বাতিল করেছেন',body:v.orderNumber+': '+i.reason,relatedEntityId:i.orderId,relatedShipmentId:i.shipmentId})
  const {reviewRevision:revision,...evidence}=v
  const original={...evidence,source:'seller_cancellation_original',reviewedRevision:revision,to:'cancelled',recordedAt:when.toISOString(),timelineId:ev.id,marketplaceNoticeId:n?.id??null}
  await tx.auditLogs.create({data:{id:stamp(owner,key),actorId:owner,action:'seller_shipment_cancel_original',entityType:'subOrders',entityId:i.shipmentId,metadata:JSON.stringify(original),createdAt:when}})
  return {original,stock:applied.stockFeed,variants:applied.variantFeed}
 }).catch(async e=>{if(await originalSellerCancel(owner,key))throw new StockIssue(409,'READ_CANCELLATION_ORIGINAL');if(e instanceof InventoryGridError||e instanceof CancelGuardError||e instanceof ConcurrentCancelError)throw new StockIssue(409,'CANCELLATION_REVIEW_CHANGED');throw e})
 for(const productId of result.stock.keys())notifyBackInStock(productId)
 for(const [variantId,productId] of result.variants)notifyVariantBackInStock(productId,variantId)
 return result.original
}
