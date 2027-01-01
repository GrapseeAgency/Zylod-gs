import {Prisma} from '@prisma/client'
import {db} from './db'
import {stockHash,stockId,stockOwner,StockIssue} from './owned-stock-register'
import {originalPickingIdentity,recordedOrderPickingIndex} from './order-picking-identity'
import {purchaseBasisForOrderItem,recordedOrderPurchaseBases} from './order-restoration-basis'
import {recordedOrderDestination} from './order-destination'
import {orderPurchaseQuantitySummary} from './order-purchase-quantity-summary'
import {persistNotification} from './notifications'
type Tx=Prisma.TransactionClient
const states=['pending','confirmed','packed','shipped','delivered','cancelled','returned'] as const
const next:Record<string,string>={pending:'confirmed',confirmed:'packed',packed:'shipped'}
const measures= {financialSettlementRecorded:false,stockChanged:false,buyerAcceptanceRecorded:false,independentCarrierScan:false}
const orderFields={id:true,orderNumber:true,paymentStatus:true,buyerId:true,shippingAddressSnapshot:true,shippingAddressId:true,financialSnapshot:true,payments:{where:{method:'cod',status:'pending'},take:1,select:{id:true}}} as const
const shipmentIncludes={order:{select:orderFields},items:{orderBy:{id:'asc'}}} as const
const loadShipments=(tx:Tx,shopId:string,ids:string[],oid:string|null)=>tx.subOrders.findMany({where:{id:{in:ids},supplierId:shopId,...(oid?{orderId:oid}:{})},include:shipmentIncludes})
type Shipment=Awaited<ReturnType<typeof loadShipments>>[number]
function shapeShipment(s:Shipment,shopId:string){
 const o=s.order,picking=recordedOrderPickingIndex(o.financialSnapshot),basis=recordedOrderPurchaseBases(o.financialSnapshot)
 const lines=s.items.map(l=>{const identity=originalPickingIdentity(picking,s,l);return {id:l.id,productId:l.productId,variantId:l.variantId,quantity:l.quantity,unitPrice:l.unitPrice,totalPrice:l.totalPrice,pickingIdentity:identity,purchaseBasis:identity?purchaseBasisForOrderItem(basis,l.id,l.quantity):null}})
 const cod=o.paymentStatus==='unpaid'&&o.payments.length>0
 const financialGate=o.paymentStatus==='paid'?'parent_marked_paid':cod?'unpaid_cod_recorded':'not_ready'
 const missing=lines.length===0||lines.some(l=>!l.pickingIdentity||!l.purchaseBasis||(l.variantId&&l.pickingIdentity.optionEvidence!=='recorded_option'))
 const expectedNext=next[s.status]??null,block=!expectedNext?'no_supplier_milestone':financialGate==='not_ready'?'payment_not_ready':missing?'original_picking_unconfirmed':null
 const d=recordedOrderDestination(o.shippingAddressSnapshot,o.shippingAddressId)
 const row={shipmentId:s.id,orderId:o.id,orderNumber:o.orderNumber,supplierProfileId:shopId,status:s.status,createdAt:s.createdAt.toISOString(),updatedAt:s.updatedAt.toISOString(),sellerGoodsSubtotal:s.subtotal,sellerCampaignDiscount:s.campaignDiscount,recordedFreight:s.shippingCost,recordedShippingMethod:s.shippingMethodName,parentPaymentStatus:o.paymentStatus,paymentGate:financialGate,paymentStatusScope:'parent_flag_not_seller_settlement',trackingNumber:s.trackingNumber,originalDestination:d,lines,quantitySummary:orderPurchaseQuantitySummary(lines),nextMilestone:block?null:expectedNext,nextMilestoneUnavailable:block,...measures}
 return {row,buyer:o.buyerId}
}
async function shipment(tx:Tx,shopId:string,sid:string,oid:string|null){
 const [row]=await loadShipments(tx,shopId,[sid],oid);if(!row)throw new StockIssue(404,'SHIPMENT_NOT_FOUND');return shapeShipment(row,shopId)
}
type Pos={id:string,ms:number}
function decode(raw:string|null,binding:string):Pos|null{
 if(!raw)return null
 try{if(raw.length>2048)throw Error();const [version,owner,id,ms]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(version!==1||owner!==binding||!stockId(id)||!Number.isSafeInteger(ms)||ms<0)throw Error();return {id,ms}}catch{throw new StockIssue(400,'SHIPMENT_POSITION_MISMATCH')}
}
export async function fulfillmentRegister(owner:string,params:URLSearchParams){
 if([...params.keys()].some(k=>!['shipmentId','orderId','q','status','after','limit'].includes(k)||params.getAll(k).length!==1))throw new StockIssue(400,'INVALID_SHIPMENT_QUERY')
 const sid=params.get('shipmentId'),oid=params.get('orderId'),q=(params.get('q')??'').trim(),status=params.get('status')??'all',limit=Number(params.get('limit')??20)
 if((sid!==null&&(!stockId(sid)||params.size!==(oid===null?1:2)))||(oid!==null&&!stockId(oid))||q.length>120||!['all',...states].includes(status)||!Number.isSafeInteger(limit)||limit<1||limit>50)throw new StockIssue(400,'INVALID_SHIPMENT_QUERY')
 return db.$transaction(async tx=>{
  const shop=await stockOwner(tx,owner)
  if(sid){const {row}=await shipment(tx,shop.id,sid,oid);return{ownerId:owner,supplierProfileId:shop.id,row}}
  const binding=stockHash([owner,shop.id,status,oid,q]),anchor=decode(params.get('after'),binding)
  const where=Prisma.sql`FROM subOrders s JOIN orders o ON o.id=s.orderId WHERE s.supplierId=${shop.id}
   ${status==='all'?Prisma.empty:Prisma.sql`AND s.status=${status}`}${oid?Prisma.sql`AND o.id=${oid}`:Prisma.empty}
   ${q?Prisma.sql`AND (s.id=${q} OR o.id=${q} OR instr(lower(o.orderNumber),lower(${q}))>0 OR instr(lower(s.trackingNumber),lower(${q}))>0 OR EXISTS
     (SELECT 1 FROM json_each(CASE WHEN json_valid(o.financialSnapshot) THEN o.financialSnapshot ELSE '{}' END,'$.shipments') snap
      JOIN json_each(CASE WHEN snap.type='object' THEN snap.value ELSE '{}' END,'$.items') line
      JOIN orderItems item ON item.subOrderId=s.id AND item.id=CASE WHEN line.type='object' THEN json_extract(line.value,'$.id') END
      WHERE CASE WHEN json_valid(o.financialSnapshot) THEN json_extract(o.financialSnapshot,'$.version') IN (1,2) END
      AND (SELECT count(*) FROM json_each(CASE WHEN json_valid(o.financialSnapshot) THEN o.financialSnapshot ELSE '{}' END,'$.shipments') parent
        JOIN json_each(CASE WHEN parent.type='object' THEN parent.value ELSE '{}' END,'$.items') l
        WHERE CASE WHEN l.type='object' THEN json_extract(l.value,'$.id')=item.id END)=1
      AND CASE WHEN snap.type='object' THEN json_extract(snap.value,'$.id')=s.id AND json_extract(snap.value,'$.supplierId')=s.supplierId END
      AND CASE WHEN line.type='object' THEN item.quantity=json_extract(line.value,'$.quantity') AND item.unitPrice=json_extract(line.value,'$.unitPrice') AND ROUND(item.totalPrice,2)=json_extract(line.value,'$.totalPrice')
      AND (instr(lower(json_extract(line.value,'$.productName')),lower(${q}))>0 OR instr(lower(json_extract(line.value,'$.name')),lower(${q}))>0 OR instr(lower(json_extract(line.value,'$.productSku')),lower(${q}))>0 OR instr(lower(json_extract(line.value,'$.variantSku')),lower(${q}))>0 OR instr(lower(json_extract(line.value,'$.sku')),lower(${q}))>0) END))`:Prisma.empty}`
  const [{n}]=await tx.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT COUNT(*) AS n ${where}`)
  const hits=await tx.$queryRaw<{id:string,ms:bigint}[]>(Prisma.sql`SELECT s.id,CAST(s.createdAt AS INTEGER) ms ${where} ${anchor?Prisma.sql`AND (s.createdAt<${anchor.ms} OR (s.createdAt=${anchor.ms} AND s.id<${anchor.id}))`:Prisma.empty} ORDER BY s.createdAt DESC,s.id DESC LIMIT ${limit+1}`)
  const page=hits.slice(0,limit),last=page.at(-1)
  const byId=new Map((await loadShipments(tx,shop.id,page.map(h=>h.id),oid)).map(s=>[s.id,s]));
  const rows=page.flatMap(hit=>{const found=byId.get(hit.id);if(!found)return [];const {row}=shapeShipment(found,shop.id);const {originalDestination:dest,lines,...item}=row;return [{...item,recipientName:dest?.contactName??null,companyName:dest?.companyName??null,lineCount:lines.length}]})
  return{ownerId:owner,supplierProfileId:shop.id,q,status,orderId:oid,totalMatching:Number(n),rows,next:hits.length>limit&&last?Buffer.from(JSON.stringify([1,binding,last.id,Number(last.ms)])).toString('base64url'):null}
 },{timeout:15000})
}
function input(b:unknown){
 if(!b||typeof b!=='object'||Array.isArray(b))throw new StockIssue(400,'INVALID_MILESTONE')
 const r=b as Record<string,unknown>
 if(!stockId(r.shipmentId)||!stockId(r.orderId)||typeof r.to!=='string'||!['confirmed','packed','shipped'].includes(r.to)||!(r.trackingNumber===undefined||r.trackingNumber===null||typeof r.trackingNumber==='string'&&r.trackingNumber.trim().length>0&&r.trackingNumber.trim().length<=120)||!(r.note===undefined||r.note===null||typeof r.note==='string'&&r.note.trim().length>0&&r.note.trim().length<=500))throw new StockIssue(400,'INVALID_MILESTONE')
 if(r.trackingNumber&&r.to!=='shipped')throw new StockIssue(400,'WAYBILL_ONLY_AT_HANDOFF')
 return {shipmentId:r.shipmentId,orderId:r.orderId,to:r.to,trackingNumber:typeof r.trackingNumber==='string'?r.trackingNumber.trim():null,note:typeof r.note==='string'?r.note.trim():null}
}
async function prepared(tx:Tx,owner:string,i:ReturnType<typeof input>){
 const shop=await stockOwner(tx,owner),s=await shipment(tx,shop.id,i.shipmentId,i.orderId)
 if(s.row.nextMilestone!==i.to)throw new StockIssue(409,s.row.nextMilestoneUnavailable??'MILESTONE_OUT_OF_SEQUENCE')
 const review={source:'seller_milestone_review',ownerId:owner,supplierProfileId:shop.id,row:s.row,proposed:i,from:s.row.status,to:i.to,waybillAfter:i.trackingNumber??s.row.trackingNumber,...measures}
 return {review:{...review,reviewRevision:stockHash(review)},buyer:s.buyer}
}
const keyId=(owner:string,key:string)=>'seller-milestone-'+stockHash([owner,key])
export async function originalMilestone(owner:string,key:string,client:Pick<Tx,'auditLogs'>=db){
 const a=await client.auditLogs.findFirst({where:{id:keyId(owner,key),actorId:owner,action:'seller_milestone_recorded',entityType:'subOrders'},select:{metadata:true,entityId:true}})
 if(!a)return null
 const d=JSON.parse(a.metadata??'null');if(d?.ownerId!==owner||d.source!=='seller_milestone_original'||d.shipmentId!==a.entityId)throw new StockIssue(503,'MILESTONE_ORIGINAL_UNAVAILABLE')
 return d
}
export async function reviewMilestone(owner:string,raw:unknown){return db.$transaction(async tx=>(await prepared(tx,owner,input(raw))).review)}
export async function fileMilestone(owner:string,key:string,raw:unknown){
 const i=input(raw),r=raw as Record<string,unknown>
 if(r.confirmMilestone!==true||typeof r.reviewRevision!=='string')throw new StockIssue(428,'REVIEW_EXACT_MILESTONE')
 return db.$transaction(async tx=>{
  if(await originalMilestone(owner,key,tx))throw new StockIssue(409,'READ_MILESTONE_ORIGINAL')
  const {review:v,buyer}=await prepared(tx,owner,i)
  if(v.reviewRevision!==r.reviewRevision)throw new StockIssue(409,'MILESTONE_REVIEW_CHANGED')
  const x=await tx.subOrders.updateMany({where:{id:i.shipmentId,orderId:i.orderId,supplierId:v.supplierProfileId,status:v.from,updatedAt:new Date(v.row.updatedAt)},data:{status:i.to,...(i.trackingNumber?{trackingNumber:i.trackingNumber}:{})}})
  if(x.count!==1)throw new StockIssue(409,'MILESTONE_REVIEW_CHANGED')
  const when=new Date(),label=i.to==='confirmed'?'Seller confirmed shipment':i.to==='packed'?'Seller recorded packing':'Seller reported handoff'
  const event=await tx.orderTracking.create({data:{subOrderId:i.shipmentId,status:i.to,location:null,note:[label,i.note].filter(Boolean).join(': '),trackedAt:when},select:{id:true}})
  const n=await persistNotification(tx,{userId:buyer,type:'order',title:label,body:'Order '+v.row.orderNumber+': '+label+'.',relatedEntityId:i.orderId,relatedShipmentId:i.shipmentId})
  const original={source:'seller_milestone_original',ownerId:owner,supplierProfileId:v.supplierProfileId,shipmentId:i.shipmentId,orderId:i.orderId,orderNumber:v.row.orderNumber,from:v.from,to:v.to,note:i.note,trackingNumber:v.waybillAfter,recordedAt:when.toISOString(),timelineId:event.id,marketplaceNoticeId:n?.id??null,originalPickingLines:v.row.lines,recordedBy:'participating_seller',...measures}
  await tx.auditLogs.create({data:{id:keyId(owner,key),actorId:owner,action:'seller_milestone_recorded',entityType:'subOrders',entityId:i.shipmentId,metadata:JSON.stringify(original),createdAt:when}})
  return original
 }).catch(async e=>{if(await originalMilestone(owner,key))throw new StockIssue(409,'READ_MILESTONE_ORIGINAL');throw e})
}
