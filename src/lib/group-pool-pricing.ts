import type { Prisma } from '@prisma/client'

export class GroupPoolConflict extends Error { readonly code='GROUP_POOL_REVIEW_REQUIRED' }
export type GroupPrice = { savings: number; quantity: number; campaignId: string | null }
const none: GroupPrice = {savings:0,quantity:0,campaignId:null}
export function historicallyCompleted(c: {status:string;targetQty:number;currentQty:number;discountedPrice:number;originalPrice:number}) {
 return c.status==='completed' && Number.isFinite(c.targetQty) && c.targetQty>0 && Number.isFinite(c.currentQty) && c.currentQty>=c.targetQty && Number.isFinite(c.discountedPrice) && c.discountedPrice>0 && Number.isFinite(c.originalPrice) && c.discountedPrice<=c.originalPrice
}
/** A filled historical pool is a seller price commitment, not a reserved
 * warehouse quantity. Real stock/MOQ checks remain the caller's responsibility.
 * No expiry policy or new participant offer is inferred from the old rows.
 * Choose the best available recorded commitment for this one line and leave
 * other commitments untouched. Ledger update + actual order sale are atomic. */
export async function applyHistoricalPoolPrice(tx:Prisma.TransactionClient, args:{buyerId:string;productId:string;variantId?:string|null;quantity:number;unitPrice:number;currency:string;orderNumber:string}):Promise<GroupPrice>{
 if(args.variantId)return none
 const campaigns=await tx.groupBuyCampaigns.findMany({where:{productId:args.productId,status:'completed'},orderBy:[{discountedPrice:'asc'},{createdAt:'asc'}]})
 if(!campaigns.length)return none
 const participants=await tx.groupBuyParticipants.findMany({where:{campaignId:{in:campaigns.map(c=>c.id)},userId:args.buyerId,status:{in:['joined','paid']}}})
 const eligible=participants.filter(p=>p.quantity>p.redeemedQty)
 let inconsistent=false
 for(const campaign of campaigns){
  const p=eligible.find(p=>p.campaignId===campaign.id)
  if(!p)continue
  if(args.currency!=='BDT'||!historicallyCompleted(campaign)||!Number.isFinite(p.quantity)||!Number.isFinite(p.redeemedQty)||p.redeemedQty<0){inconsistent=true;continue}
  // If the ordinary tier rate is already cheaper do not waste a prior
  // entitlement; the buyer pays the lower ordinary price.
  if(campaign.discountedPrice>=args.unitPrice)continue
  const units=Math.min(args.quantity,p.quantity-p.redeemedQty)
  const savings=Math.max(0,Math.round(units*(args.unitPrice-campaign.discountedPrice)*100)/100)
  if(units<=0||savings<=0)continue
  const updated=await tx.groupBuyParticipants.updateMany({where:{id:p.id,redeemedQty:p.redeemedQty,quantity:p.quantity,status:p.status},data:{redeemedQty:{increment:units}}})
  if(updated.count!==1)throw new GroupPoolConflict('The historical group price allocation changed. Refresh the current order; no purchase was placed.')
  await tx.auditLogs.create({data:{actorId:args.buyerId,action:'historical_group_price_applied',entityType:'orders',entityId:args.orderNumber,metadata:JSON.stringify({campaignId:campaign.id,participantId:p.id,productId:args.productId,quantity:units,recordedRate:campaign.discountedPrice,ordinaryUnitPrice:args.unitPrice,savings,physicalStockReserved:false,redeemedBefore:p.redeemedQty})}})
  return {savings,quantity:units,campaignId:campaign.id}
 }
 if(inconsistent)throw new GroupPoolConflict('A historical group price record requires support review. No price was inferred or purchase placed.')
 return none
}
