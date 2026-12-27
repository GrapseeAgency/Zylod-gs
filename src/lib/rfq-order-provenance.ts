import { db } from '@/lib/db'
import { parseBasketOffer } from './rfq-basket'
import { parseRequestedSku, parseRfqOffer, sameRfqSku, type RfqOffer } from './rfq-offer'

type OrderRef={id:string;buyerId:string;orderNumber:string}
type ShippedItem={id:string;productId:string;variantId:string|null;quantity:number;unitPrice:number;totalPrice:number}
type Shipment={supplierId:string;items:ShippedItem[]}
type AwardLine=RfqOffer & {requestItemId?:string}
const equalTerms=(a:AwardLine,b:AwardLine)=>a.requestItemId===b.requestItemId&&sameRfqSku(a,b)&&a.quantity===b.quantity&&a.pricePerUnit===b.pricePerUnit&&a.totalPrice===b.totalPrice
function metadata(raw:string|null){
  if(!raw)return null
  try{const v=JSON.parse(raw);return v&&typeof v==='object'&&!Array.isArray(v)?v:null}catch{return null}
}

/** Call only AFTER the order endpoint's existing authorization. No catalog
 * lookups or current list prices: return the conversion-time agreement, not
 * reconstructed history. RFQ conversions support just one supplier shipment. */
export async function readNegotiatedOrderSource(order:OrderRef,visible:Shipment[]){
  if(visible.length!==1)return null
  const shipment=visible[0]
  const rows=await db.rfqRequests.findMany({where:{convertedOrderId:order.id,convertedOrderNumber:order.orderNumber,buyerId:order.buyerId},take:2,
    select:{id:true,title:true,description:true,requestMode:true,items:{select:{id:true,productName:true,specifications:true,unit:true,quantity:true,requestedSkuSnapshot:true,requestedBaseUnit:true,requestedBundleSize:true}},
      quotes:{where:{status:'accepted'},take:2,select:{id:true,supplierId:true,offerMode:true,offerSnapshot:true,revision:true,totalPrice:true,pricePerUnit:true,deliveryDays:true,message:true}}}})
  if(rows.length!==1)return null
  const r=rows[0],q=r.quotes[0]
  if(r.quotes.length!==1||!q||q.supplierId!==shipment.supplierId)return null
  const request={id:r.id,title:r.title,description:r.description,mode:r.requestMode}
  const link={evidence:'request_link_only' as const,request,quote:null,lines:[]}
  const events=await db.auditLogs.findMany({where:{action:'rfq_converted_to_order',entityType:'rfqRequests',entityId:r.id,actorId:order.buyerId},take:2,select:{metadata:true,createdAt:true}})
  if(events.length!==1)return link
  const audit=metadata(events[0].metadata)
  if(!audit||audit.after?.convertedOrderId!==order.id||audit.after?.convertedOrderNumber!==order.orderNumber||audit.quoteId!==q.id||audit.revision!==q.revision)return link
  const basket=q.offerMode==='basket'
  const auditedSingle=basket?null:parseRfqOffer(JSON.stringify(audit.offer))
  const historical:AwardLine[]|null=basket?parseBasketOffer(JSON.stringify(audit.lines),'basket'):(auditedSingle?[auditedSingle]:null)
  if(!historical||historical.length!==shipment.items.length)return link
  // Legacy genuinely converted simple SKUs may have no explicit quote
  // snapshot. They still require an exact conversion audit and order item.
  const quotedSingle=basket?null:parseRfqOffer(q.offerSnapshot)
  const sheet:AwardLine[]|null=basket?parseBasketOffer(q.offerSnapshot,'basket'):(quotedSingle?[quotedSingle]:null)
  if((q.offerMode!==null||q.offerSnapshot!==null)&&(!sheet||sheet.length!==historical.length||historical.some(h=>!sheet.some(s=>equalTerms(h,s)))))return link
  if(!basket&&q.pricePerUnit!==historical[0].pricePerUnit)return link
  if(Math.round(q.totalPrice*100)!==historical.reduce((n,l)=>n+Math.round(l.totalPrice*100),0))return link
  const matched=new Set<string>()
  const lines:{orderItemId:string;requestItemId:string|null;requested:{productName:string;specifications:string|null;quantity:number;unit:string;baseUnit:string|null;bundleSize:number|null}|null;offer:AwardLine}[]=[]
  for(const offer of historical){
    const items=shipment.items.filter(i=>i.productId===offer.productId&&i.variantId===offer.variantId&&i.quantity===offer.quantity&&i.unitPrice===offer.pricePerUnit&&i.totalPrice===offer.totalPrice)
    if(offer.supplierId!==shipment.supplierId||items.length!==1||matched.has(items[0].id))return link
    matched.add(items[0].id)
    const spec=offer.requestItemId?r.items.find(i=>i.id===offer.requestItemId):r.items.length===1?r.items[0]:null
    if(basket&&!spec)return link
    const requestedSku=spec?parseRequestedSku(spec.requestedSkuSnapshot):null
    lines.push({orderItemId:items[0].id,requestItemId:spec?.id??null,requested:spec?{productName:spec.productName,specifications:spec.specifications,quantity:spec.quantity,unit:spec.unit,
      baseUnit:spec.requestedBaseUnit??requestedSku?.baseUnit??null,bundleSize:spec.requestedBundleSize??requestedSku?.bundleSize??null}:null,offer})
  }
  return {evidence:'verified_at_conversion' as const,request,
    quote:{id:q.id,revision:q.revision,supplierId:q.supplierId,totalPrice:q.totalPrice,deliveryDays:q.deliveryDays,message:q.message},
    convertedAt:events[0].createdAt,lines}
}
