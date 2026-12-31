import {z} from 'zod'
import type {Prisma,buyerPickupSelections} from '@prisma/client'
import {PickupProblem,pickupEnabled,pickupId,revision,publicPoint,publicSupplier,safeSupplier,pageNext,getAnchor,limit} from '@/lib/supplier-pickup-point'
type Tx=Pick<Prisma.TransactionClient,'subOrders'|'supplierProfiles'|'supplierPickupPoints'|'shipmentPickupOffers'|'shipmentPickupChoice'|'buyerPickupSelections'|'auditLogs'|'deliveryAssignments'>
export type PickupActor={id:string;role:'buyer'|'supplier'}
export const pickupCommand=z.discriminatedUnion('action',[
 z.object({action:z.literal('offer'),subOrderId:pickupId,pointId:pickupId,pointRevision:revision,expectedOfferRevision:revision.nullable(),offerForSelectedShipment:z.literal(true)}).strict(),
 z.object({action:z.literal('withdraw_offer'),subOrderId:pickupId,offerId:pickupId,expectedOfferRevision:revision}).strict(),
 z.object({action:z.literal('select'),subOrderId:pickupId,pointId:pickupId,pointRevision:revision,offerId:pickupId,offerRevision:revision,previousSelectionId:pickupId.nullable()}).strict(),
])
type Cmd=z.infer<typeof pickupCommand>
async function shipment(tx:Tx,p:PickupActor,order:string,sub:string){
 if(!pickupId.safeParse(sub).success)throw new PickupProblem(400,'SHIPMENT_REQUIRED')
 const own=p.role==='supplier'?await tx.supplierProfiles.findFirst({where:{userId:p.id},select:{id:true}}):null
 if(p.role==='supplier'&&!own)throw new PickupProblem(403,'SUPPLIER_PROFILE_REQUIRED')
 const s=await tx.subOrders.findFirst({where:{id:sub,orderId:order,...(p.role==='buyer'?{order:{buyerId:p.id}}:{supplierId:own!.id})},select:{id:true,orderId:true,supplierId:true,status:true,trackingNumber:true,order:{select:{buyerId:true}}}})
 if(!s)throw new PickupProblem(404,'SHIPMENT_NOT_FOUND');return s
}
type Ship=Awaited<ReturnType<typeof shipment>>
const commercial={reservationCreated:false,stockReserved:false,appointmentBooked:false,freightChanged:false,deliveryMethodChanged:false,readyForCollection:false} as const
async function eligible(tx:Tx,s:Ship){
 if(!pickupEnabled())return 'operator_not_configured'
 if(!['confirmed','packed'].includes(s.status))return 'shipment_not_eligible'
 if(s.trackingNumber?.trim()||await tx.deliveryAssignments.findFirst({where:{subOrderId:s.id,status:'active'},select:{id:true}}))return 'dispatch_already_recorded'
 if(!await tx.supplierProfiles.findFirst({where:{id:s.supplierId,...publicSupplier},select:{id:true}}))return 'supplier_not_available'
 return 'eligible'
}
const pointInclude={supplier:{select:safeSupplier}} as const
type Offered=Prisma.shipmentPickupOffersGetPayload<{include:{point:{include:typeof pointInclude}}}>
function option(o:Offered,s:Ship){
 if(!o.offered||o.orderId!==s.orderId||o.subOrderId!==s.id||o.buyerId!==s.order.buyerId||o.supplierId!==s.supplierId||o.point.supplierId!==s.supplierId||!o.point.published||o.pointRevision!==o.point.revision||o.point.declaredDailyVisits===0)return null
 const point=publicPoint(o.point,o.point.supplier);if(!point)return null
 return {offerId:o.id,offerRevision:o.revision,pointId:o.pointId,pointRevision:o.pointRevision,point,source:'supplier_offered_for_this_shipment',...commercial}
}
function receipt(r:buyerPickupSelections){
 const point=JSON.parse(r.pointSnapshot)
 if(point?.id!==r.pointId||point?.revision!==r.pointRevision||point?.supplier?.id!==r.supplierId||point.source!=='supplier_published_collection_point')throw new PickupProblem(503,'ORIGINAL_PICKUP_SELECTION_UNAVAILABLE')
 return {id:r.id,orderId:r.orderId,subOrderId:r.subOrderId,offerId:r.offerId,offerRevision:r.offerRevision,pointId:r.pointId,pointRevision:r.pointRevision,point,replacesSelectionId:r.replacesSelectionId,filedAt:r.filedAt.toISOString(),source:'buyer_pickup_preference',...commercial}
}
async function current(tx:Tx,s:Ship){
 const ptr=await tx.shipmentPickupChoice.findFirst({where:{subOrderId:s.id,buyerId:s.order.buyerId,orderId:s.orderId},select:{selectionId:true}})
 if(!ptr)return null
 const r=await tx.buyerPickupSelections.findFirst({where:{id:ptr.selectionId,orderId:s.orderId,buyerId:s.order.buyerId,subOrderId:s.id,supplierId:s.supplierId}})
 if(!r)throw new PickupProblem(503,'ORIGINAL_PICKUP_SELECTION_UNAVAILABLE');return receipt(r)
}
export async function previousSelection(tx:Tx,p:PickupActor,order:string,key:string,v:Extract<Cmd,{action:'select'}>){
 if(p.role!=='buyer')throw new PickupProblem(403,'BUYER_ONLY')
 const s=await shipment(tx,p,order,v.subOrderId),r=await tx.buyerPickupSelections.findUnique({where:{buyerId_requestKey:{buyerId:p.id,requestKey:key}}})
 if(!r)return null
 if(r.orderId!==order||r.subOrderId!==s.id||r.supplierId!==s.supplierId||r.offerId!==v.offerId||r.offerRevision!==v.offerRevision||r.pointId!==v.pointId||r.pointRevision!==v.pointRevision||r.replacesSelectionId!==v.previousSelectionId)throw new PickupProblem(409,'PICKUP_SELECTION_INTENT_CHANGED')
 return {created:false,data:receipt(r)}
}
export async function shipmentPoints(tx:Tx,p:PickupActor,order:string,q:URLSearchParams,key:string|null){
 if(['subOrderId','view','cursor','limit','pointId'].some(k=>q.getAll(k).length>1))throw new PickupProblem(400,'INVALID_PICKUP_PAGE')
 const sub=q.get('subOrderId')??'',s=await shipment(tx,p,order,sub),mode=q.get('view')??'offers'
 if(key){
  if(p.role!=='buyer'||q.has('view')||q.has('cursor')||q.has('pointId')||q.has('limit'))throw new PickupProblem(400,'INVALID_PICKUP_QUERY')
  const r=await tx.buyerPickupSelections.findFirst({where:{buyerId:p.id,requestKey:key,orderId:order,subOrderId:sub,supplierId:s.supplierId}});if(!r)throw new PickupProblem(404,'PICKUP_SELECTION_NOT_FOUND')
  return receipt(r)
 }
 if(mode==='offer_status'){
  if(p.role!=='supplier')throw new PickupProblem(403,'SUPPLIER_ONLY')
  const pointId=q.get('pointId');if(!pickupId.safeParse(pointId).success||q.has('cursor')||q.has('limit'))throw new PickupProblem(400,'INVALID_PICKUP_QUERY')
  const o=await tx.shipmentPickupOffers.findFirst({where:{orderId:order,subOrderId:sub,supplierId:s.supplierId,buyerId:s.order.buyerId,pointId:pointId!},select:{id:true,pointId:true,pointRevision:true,revision:true,offered:true}});return {offer:o??null}
 }
 if(q.has('pointId')||mode!=='offers'&&mode!=='history')throw new PickupProblem(400,'INVALID_PICKUP_QUERY')
 const scope=JSON.stringify([p.id,p.role,order,sub,mode]),at=getAnchor(q.get('cursor'),scope),n=limit(q)
 if(mode==='history'){
  const rows=await tx.buyerPickupSelections.findMany({where:{orderId:order,subOrderId:sub,buyerId:s.order.buyerId,supplierId:s.supplierId,...at&&{OR:[{filedAt:{lt:at.at}},{filedAt:at.at,id:{lt:at.id}}]}},orderBy:[{filedAt:'desc'},{id:'desc'}],take:n+1}),page=rows.slice(0,n),last=page.at(-1)
  return {orderId:order,subOrderId:sub,items:page.map(receipt),nextCursor:rows.length>n&&last?pageNext(scope,last.filedAt,last.id):null}
 }
 const reason=await eligible(tx,s),cur=await current(tx,s),where={orderId:order,subOrderId:sub,buyerId:s.order.buyerId,supplierId:s.supplierId,offered:true,point:{published:true,supplier:publicSupplier}}
 const rs=reason==='eligible'?await tx.shipmentPickupOffers.findMany({where:{...where,...at&&{OR:[{filedAt:{lt:at.at}},{filedAt:at.at,id:{lt:at.id}}]}},include:{point:{include:pointInclude}},orderBy:[{filedAt:'desc'},{id:'desc'}],take:n+1}):[]
 const page=rs.slice(0,n),last=page.at(-1),oldOffer=cur&&reason==='eligible'?await tx.shipmentPickupOffers.findFirst({where:{...where,id:cur.offerId},include:{point:{include:pointInclude}}}):null
 return {orderId:order,subOrderId:sub,shipmentStatus:s.status,viewerRole:p.role,capabilities:{canOffer:p.role==='supplier'&&reason==='eligible',canSelect:p.role==='buyer'&&reason==='eligible',reason},offers:page.flatMap(o=>{const v=option(o,s);return v?[v]:[]}),
 currentSelection:cur,currentSelectionEligibility:!cur?null:reason!=='eligible'?reason:oldOffer&&option(oldOffer,s)&&oldOffer.revision===cur.offerRevision&&oldOffer.pointRevision===cur.pointRevision?'still_offered':'no_longer_offered',
 nextCursor:rs.length>n&&last?pageNext(scope,last.filedAt,last.id):null,...commercial}
}
export async function writeShipmentPoint(tx:Tx,p:PickupActor,order:string,key:string|null,v:Cmd){
 const s=await shipment(tx,p,order,v.subOrderId)
 if(v.action==='select'){const prev=await previousSelection(tx,p,order,key!,v);if(prev)return prev}
 else if(p.role!=='supplier')throw new PickupProblem(403,'SUPPLIER_ONLY')
 const scope={orderId:order,subOrderId:s.id,supplierId:s.supplierId,buyerId:s.order.buyerId}
 const audit=(action:string,type:string,id:string)=>tx.auditLogs.create({data:{actorId:p.id,action,entityType:type,entityId:id,metadata:JSON.stringify({orderId:order,subOrderId:s.id})}})
 if(v.action==='withdraw_offer'){
  const o=await tx.shipmentPickupOffers.findFirst({where:{...scope,id:v.offerId}});if(!o)throw new PickupProblem(404,'PICKUP_OFFER_NOT_FOUND')
  if(!o.offered&&o.revision===v.expectedOfferRevision+1)return {created:false,data:{id:o.id,revision:o.revision,offered:false}}
  if(!o.offered||o.revision!==v.expectedOfferRevision)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
  const changed=await tx.shipmentPickupOffers.updateMany({where:{id:o.id,revision:o.revision,offered:true},data:{offered:false,revision:{increment:1}}});if(changed.count!==1)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
  await audit('supplier_withdrew_shipment_pickup_offer','shipmentPickupOffers',o.id);return {created:false,data:{id:o.id,revision:o.revision+1,offered:false}}
 }
 const why=await eligible(tx,s);if(why!=='eligible')throw new PickupProblem(why==='operator_not_configured'?503:409,'PICKUP_'+why.toUpperCase())
 const pt=await tx.supplierPickupPoints.findFirst({where:{id:v.pointId,supplierId:s.supplierId,published:true,supplier:publicSupplier},include:pointInclude})
 if(!pt||pt.revision!==v.pointRevision||pt.declaredDailyVisits===0||!publicPoint(pt,pt.supplier))throw new PickupProblem(409,'PICKUP_POINT_CHANGED')
 if(v.action==='offer'){
  const o=await tx.shipmentPickupOffers.findUnique({where:{subOrderId_pointId:{subOrderId:s.id,pointId:pt.id}}})
  if(o&&(o.buyerId!==s.order.buyerId||o.orderId!==order||o.supplierId!==s.supplierId))throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
  if(o?.offered&&o.pointRevision===v.pointRevision&&(o.revision===v.expectedOfferRevision||v.expectedOfferRevision===null&&o.revision===1||v.expectedOfferRevision!==null&&o.revision===v.expectedOfferRevision+1))return {created:false,data:{id:o.id,revision:o.revision,pointId:o.pointId,pointRevision:o.pointRevision,offered:true}}
  if((o?.revision??null)!==v.expectedOfferRevision)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
  const row=o?await tx.shipmentPickupOffers.update({where:{id:o.id,revision:o.revision},data:{offered:true,pointRevision:pt.revision,revision:{increment:1},filedAt:new Date()}}):await tx.shipmentPickupOffers.create({data:{...scope,pointId:pt.id,pointRevision:pt.revision}})
  await audit('supplier_offered_shipment_pickup_point','shipmentPickupOffers',row.id);return {created:!o,data:{id:row.id,revision:row.revision,pointId:row.pointId,pointRevision:row.pointRevision,offered:true}}
 }
 const o=await tx.shipmentPickupOffers.findFirst({where:{...scope,id:v.offerId,offered:true,pointId:pt.id,pointRevision:pt.revision,revision:v.offerRevision},include:{point:{include:pointInclude}}})
 if(!o)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
 const actual=option(o,s);if(!actual)throw new PickupProblem(409,'PICKUP_OFFER_CHANGED')
 const cur=await current(tx,s);if((cur?.id??null)!==v.previousSelectionId)throw new PickupProblem(409,'CURRENT_PICKUP_SELECTION_CHANGED')
 if(cur?.offerId===o.id&&cur.offerRevision===o.revision&&cur.pointRevision===pt.revision)throw new PickupProblem(409,'PICKUP_PREFERENCE_ALREADY_RECORDED')
 const row=await tx.buyerPickupSelections.create({data:{...scope,requestKey:key!,offerId:o.id,offerRevision:o.revision,pointId:pt.id,pointRevision:pt.revision,replacesSelectionId:cur?.id??null,pointSnapshot:JSON.stringify(actual.point)}})
 await tx.shipmentPickupChoice.upsert({where:{subOrderId:s.id},create:{subOrderId:s.id,orderId:order,buyerId:s.order.buyerId,selectionId:row.id},update:{orderId:order,buyerId:s.order.buyerId,selectionId:row.id}})
 await audit('buyer_selected_pickup_preference','buyerPickupSelections',row.id)
 return {created:true,data:receipt(row)}
}
