import {createHash} from 'node:crypto'
import type {Prisma,buyerGoodsReceipts} from '@prisma/client'
import {z} from 'zod'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {purchaseBasisForOrderItem,recordedOrderPurchaseBases,type RecordedPurchaseBasis} from '@/lib/order-restoration-basis'
import {originalPickingIdentity,recordedOrderPickingIndex} from '@/lib/order-picking-identity'

const id=z.string().min(1).max(160)
const cmd=z.object({subOrderId:id,expectedRevision:z.string().regex(/^v1-[a-f0-9]{64}$/),confirmedPhysicalCount:z.literal(true),
  lines:z.array(z.object({orderItemId:id,receivedQuantity:z.string().min(1).max(64)}).strict()).min(1).max(500)}).strict()
type Tx=Pick<Prisma.TransactionClient,'buyerGoodsReceipts'|'subOrders'|'auditLogs'>
type Basis=Pick<RecordedPurchaseBasis,'unit'|'baseUnit'|'bundleSize'>
type Measured={orderItemId:string;orderedQuantity:number;purchaseBasis:Basis;previousReceived:number;receivedQuantity:number;newlyReceived:number}
export class GoodsProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
function hundredths(v:unknown){
 if(typeof v==='string'&&/^\+?(?:0+(?:\.0*)?|\.0+)$/.test(v.trim().replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x09e6))))return 0
 if(v===0)return 0
 const n=exactPurchaseQuantity(v)
 return n===null?null:Math.round(n*100)
}
export function goodsKey(k:string|null,required:boolean){if(k===null&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new GoodsProblem(400,'INVALID_FILING_KEY');return k}
export function parseGoods(raw:unknown){
 const got=cmd.safeParse(raw);if(!got.success)throw new GoodsProblem(422,'INVALID_PHYSICAL_COUNT')
 const d=got.data,seen=new Set<string>()
 const lines=d.lines.map(l=>{
  const amount=hundredths(l.receivedQuantity)
  if(amount===null||seen.has(l.orderItemId))throw new GoodsProblem(422,'INVALID_PHYSICAL_COUNT')
  seen.add(l.orderItemId);return {orderItemId:l.orderItemId,minor:amount}
 }).sort((a,b)=>a.orderItemId<b.orderItemId?-1:1)
 return {subOrderId:d.subOrderId,expectedRevision:d.expectedRevision,lines,terms:JSON.stringify([d.subOrderId,d.expectedRevision,lines])}
}
type Input=ReturnType<typeof parseGoods>
const projection={id:true,supplierId:true,status:true,orderId:true,order:{select:{financialSnapshot:true}},
  items:{orderBy:{id:'asc' as const},select:{id:true,productId:true,quantity:true,unitPrice:true,totalPrice:true}}} as const
async function scope(tx:Tx,who:string,orderId:string,subOrderId:string){
 if(!id.safeParse(subOrderId).success)throw new GoodsProblem(400,'SHIPMENT_REQUIRED')
 const s=await tx.subOrders.findFirst({where:{id:subOrderId,orderId,order:{buyerId:who}},select:projection})
 if(!s)throw new GoodsProblem(404,'SHIPMENT_NOT_FOUND')
 return s
}
type S=Awaited<ReturnType<typeof scope>>
function measurements(row:buyerGoodsReceipts):Measured[]{
 try{
  const raw=JSON.parse(row.measurementJson);if(!Array.isArray(raw)||!raw.length)throw Error()
  const seen=new Set<string>()
  for(const m of raw){
   const b=m?.purchaseBasis
   if(typeof m?.orderItemId!=='string'||!m.orderItemId||seen.has(m.orderItemId)||!b||typeof b.unit!=='string'||typeof b.baseUnit!=='string'||!b.baseUnit||
     !(b.bundleSize===null?b.unit===b.baseUnit:b.unit==='bundle'&&typeof b.bundleSize==='number'&&Number.isFinite(b.bundleSize)&&b.bundleSize>1))throw Error()
   const [o,p,r,n]=[m.orderedQuantity,m.previousReceived,m.receivedQuantity,m.newlyReceived].map(x=>typeof x==='number'?hundredths(x):null)
   if(o===null||!o||p===null||r===null||n===null||r>o||p>r||n!==r-p)throw Error()
   seen.add(m.orderItemId)
  }
  return raw
 }catch{throw new GoodsProblem(409,'ORIGINAL_MEASUREMENTS_UNAVAILABLE')}
}
function receipt(row:buyerGoodsReceipts){
 return {id:row.id,source:'buyer_physical_count' as const,orderId:row.orderId,subOrderId:row.subOrderId,supplierId:row.supplierId,sequence:row.sequence,
  filedAt:row.filedAt.toISOString(),lines:measurements(row),carrierProof:false,settlementAuthorized:false,stockChanged:false}
}
async function overview(tx:Tx,who:string,s:S){
 const latest=await tx.buyerGoodsReceipts.findFirst({where:{buyerId:who,orderId:s.orderId,subOrderId:s.id},orderBy:{sequence:'desc'}})
 const previous=latest?receipt(latest):null,old=new Map(previous?.lines.map(x=>[x.orderItemId,x]))
 const bases=recordedOrderPurchaseBases(s.order.financialSnapshot),labels=recordedOrderPickingIndex(s.order.financialSnapshot)
 let invalid=!s.items.length||s.items.length>500||!!previous&&old.size!==s.items.length
 const lines=s.items.map(i=>{
  const basis=purchaseBasisForOrderItem(bases,i.id,i.quantity),prior=old.get(i.id),n=hundredths(i.quantity),already=prior?hundredths(prior.receivedQuantity):0
  if(!basis||n===null||n<=0||already===null||already>n||!!previous&&(!prior||prior.orderedQuantity!==i.quantity||JSON.stringify(prior.purchaseBasis)!==JSON.stringify(basis)))invalid=true
  return {orderItemId:i.id,productId:i.productId,orderedQuantity:i.quantity,purchaseBasis:basis,pickingIdentity:originalPickingIdentity(labels,s,i),
    previousReceived:prior?.receivedQuantity??0,remaining:n!==null&&already!==null&&already<=n?(n-already)/100:null}
 })
 const revision='v1-'+createHash('sha256').update(JSON.stringify([s.orderId,s.id,s.supplierId,s.status,latest?.sequence??0,lines])).digest('hex')
 const reason=invalid?'original_terms_require_review':s.status!=='delivered'?'shipment_not_delivered':!lines.some(l=>l.remaining!==null&&l.remaining>0)?'all_quantities_recorded':'eligible'
 return {orderId:s.orderId,subOrderId:s.id,supplierId:s.supplierId,shipmentStatus:s.status,revision,eligibility:{canFile:reason==='eligible',reason},lines,latestReceipt:previous}
}
export async function goodsRead(tx:Tx,who:string,order:string,shipment:string,key:string|null,seq?:number){
 const s=await scope(tx,who,order,shipment)
 if(!key&&seq===undefined)return overview(tx,who,s)
 const row=await tx.buyerGoodsReceipts.findFirst({where:{orderId:order,subOrderId:shipment,buyerId:who,...(key?{requestKey:key}:{}),...(seq===undefined?{}:{sequence:seq})}})
 if(!row)throw new GoodsProblem(404,'GOODS_RECEIPT_NOT_FOUND')
 return receipt(row)
}
export async function resolveGoods(tx:Tx,who:string,order:string,key:string,v:Input){
 const prior=await tx.buyerGoodsReceipts.findUnique({where:{buyerId_requestKey:{buyerId:who,requestKey:key}}})
 if(!prior)return null
 if(prior.orderId!==order||prior.subOrderId!==v.subOrderId||prior.terms!==v.terms)throw new GoodsProblem(409,'GOODS_RECEIPT_INTENT_CHANGED')
 return {created:false,data:receipt(prior)}
}
export async function goodsFile(tx:Tx,who:string,order:string,key:string,v:Input){
 const s=await scope(tx,who,order,v.subOrderId)
 const previous=await resolveGoods(tx,who,order,key,v);if(previous)return previous
 const current=await overview(tx,who,s)
 if(current.revision!==v.expectedRevision)throw new GoodsProblem(409,'GOODS_RECEIPT_REVIEW_CHANGED')
 if(!current.eligibility.canFile)throw new GoodsProblem(409,current.eligibility.reason.toUpperCase())
 if(v.lines.length!==current.lines.length)throw new GoodsProblem(422,'REVIEW_EVERY_SHIPMENT_LINE')
 const byId=new Map(v.lines.map(l=>[l.orderItemId,l.minor]))
 const measured=current.lines.map(l=>{
  const amount=byId.get(l.orderItemId),prev=hundredths(l.previousReceived)!,max=hundredths(l.orderedQuantity)!
  if(amount===undefined||amount<prev||amount>max)throw new GoodsProblem(422,'COUNT_OUTSIDE_REVIEWED_QUANTITY')
  return {orderItemId:l.orderItemId,orderedQuantity:l.orderedQuantity,purchaseBasis:l.purchaseBasis!,previousReceived:l.previousReceived,receivedQuantity:amount/100,newlyReceived:(amount-prev)/100}
 })
 if(!measured.some(l=>l.newlyReceived>0))throw new GoodsProblem(422,'NO_NEW_PHYSICAL_QUANTITY')
 const row=await tx.buyerGoodsReceipts.create({data:{orderId:order,subOrderId:s.id,buyerId:who,supplierId:s.supplierId,requestKey:key,reviewedRevision:v.expectedRevision,
  sequence:(current.latestReceipt?.sequence??0)+1,terms:v.terms,measurementJson:JSON.stringify(measured)}})
 await tx.auditLogs.create({data:{actorId:who,action:'buyer_physical_count_filed',entityType:'buyerGoodsReceipts',entityId:row.id,metadata:JSON.stringify({orderId:order,subOrderId:s.id,sequence:row.sequence})}})
 return {created:true,data:receipt(row)}
}
