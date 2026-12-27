import { db } from './db'

type Evidence='recorded'|'legacy_exact_reference'
export type ServiceNoticeTarget={kind:'sample';id:string;evidence:Evidence} |
  {kind:'inspection';id:string;orderId:string;evidence:Evidence}
type Notice={id:string;type:string;relatedEntityId:string|null;relatedShipmentId:string|null;relatedPaymentId:string|null;
  relatedQuoteId:string|null;relatedServiceKind:string|null;relatedServiceOrderId:string|null}
type Recipient={id:string;userType:string}
const serviceCandidate=(row:Notice)=>row.type==='order'&&!!row.relatedEntityId&&!row.relatedShipmentId&&!row.relatedPaymentId&&!row.relatedQuoteId

/** An explicit persisted new typed reference is the original destination.
 * Do not repurpose any existing order/payment/quote target. */
export function recordedServiceTarget(row:Notice):ServiceNoticeTarget|null{
  if(!serviceCandidate(row)||!row.relatedEntityId)return null
  if(row.relatedServiceKind==='sample'&&row.relatedServiceOrderId===null)
    return {kind:'sample',id:row.relatedEntityId,evidence:'recorded'}
  if(row.relatedServiceKind==='inspection'&&row.relatedServiceOrderId)
    return {kind:'inspection',id:row.relatedEntityId,orderId:row.relatedServiceOrderId,evidence:'recorded'}
  return null
}

/** Earlier service notices stored the service's actual id in relatedEntityId.
 * Resolve only a unique, corroborating actual record and its existing
 * participant/administrator scope. Never use copy/title guesses or rewrite
 * notices; absent, ambiguous or actual order references remain unchanged. */
export async function resolveServiceNoticeTargets(rows:Notice[],recipient:Recipient){
  const targets=new Map<string,ServiceNoticeTarget>()
  const candidates:Notice[]=[]
  for(const row of rows){
    const recorded=recordedServiceTarget(row)
    if(recorded){targets.set(row.id,recorded);continue}
    if(serviceCandidate(row)&&row.relatedServiceKind===null&&row.relatedServiceOrderId===null)candidates.push(row)
  }
  const ids=[...new Set(candidates.flatMap(row=>row.relatedEntityId?[row.relatedEntityId]:[]))]
  if(!ids.length)return targets
  const [orders,samples,inspections]=await Promise.all([
    db.orders.findMany({where:{id:{in:ids}},select:{id:true}}),
    db.sampleOrders.findMany({where:{id:{in:ids}},select:{id:true,buyerId:true,supplier:{select:{userId:true}}}}),
    db.inspectionRequests.findMany({where:{id:{in:ids}},select:{id:true,buyerId:true,orderId:true}}),
  ])
  const orderIds=new Set(orders.map(row=>row.id)),sampleById=new Map(samples.map(row=>[row.id,row])),inspectionById=new Map(inspections.map(row=>[row.id,row]))
  for(const row of candidates){
    const id=row.relatedEntityId
    if(!id||orderIds.has(id))continue
    const sample=sampleById.get(id),inspection=inspectionById.get(id)
    if(sample&&inspection)continue
    if(sample&&(sample.buyerId===recipient.id||sample.supplier.userId===recipient.id))
      targets.set(row.id,{kind:'sample',id,evidence:'legacy_exact_reference'})
    else if(inspection&&(inspection.buyerId===recipient.id||recipient.userType==='admin')&&inspection.orderId)
      targets.set(row.id,{kind:'inspection',id,orderId:inspection.orderId,evidence:'legacy_exact_reference'})
  }
  return targets
}
