import { db } from './db'

export type ReturnRefundNoticeTarget =
  | {kind:'return';orderId:string;returnId:string;evidence:'recorded'}
  | {kind:'refund';orderId:string;returnId:string;refundId:string;evidence:'recorded'}
  | {kind:'notice_only';evidence:'recorded'}

type Row = {
  id:string;userId:string;type:string;relatedEntityId:string|null;relatedReturnId:string|null;relatedRefundId:string|null
  relatedPaymentId:string|null;relatedShipmentId:string|null;relatedQuoteId:string|null;relatedServiceKind:string|null;relatedComplaintTargetKind:string|null
}

/** A return decision is not a payment. Only the writer of a processed refund
 * records that individual receipt's ID. Multiple partial refunds can belong
 * to one return. Do not derive the original event from today's return status,
 * an amount, a translated notice title, or a previously untyped reference. */
export async function resolveReturnRefundTargets(rows:Row[],recipient:string) {
  const marked=rows.filter(n=>n.relatedReturnId!==null || n.relatedRefundId!==null)
  const targets=new Map<string,ReturnRefundNoticeTarget>()
  if(!marked.length)return targets
  const returnIds=[...new Set(marked.flatMap(n=>n.relatedReturnId?[n.relatedReturnId]:[]))]
  const refundIds=[...new Set(marked.flatMap(n=>n.relatedRefundId?[n.relatedRefundId]:[]))]
  const orderIds=[...new Set(marked.flatMap(n=>n.relatedEntityId?[n.relatedEntityId]:[]))]
  const [returns,refunds,orders]=await Promise.all([
    db.returnRequests.findMany({where:{id:{in:returnIds},buyerId:recipient},select:{id:true,orderId:true}}),
    db.refunds.findMany({where:{id:{in:refundIds},buyerId:recipient,status:'processed'},select:{id:true,orderId:true,returnRequestId:true}}),
    db.orders.findMany({where:{id:{in:orderIds},buyerId:recipient},select:{id:true}}),
  ])
  const returnById=new Map(returns.map(r=>[r.id,r])),refundById=new Map(refunds.map(r=>[r.id,r])),ownedOrders=new Set(orders.map(r=>r.id))
  for(const n of marked){
    targets.set(n.id,{kind:'notice_only',evidence:'recorded'})
    if(n.userId!==recipient || n.type!=='payment' || n.relatedPaymentId || n.relatedShipmentId || n.relatedQuoteId || n.relatedServiceKind || n.relatedComplaintTargetKind)continue
    const orderId=n.relatedEntityId,ret=n.relatedReturnId&&returnById.get(n.relatedReturnId)
    if(!orderId || !ret || ret.orderId!==orderId || !ownedOrders.has(orderId))continue
    if(n.relatedRefundId===null){targets.set(n.id,{kind:'return',orderId,returnId:ret.id,evidence:'recorded'});continue}
    const refund=refundById.get(n.relatedRefundId)
    if(refund?.orderId===orderId && refund.returnRequestId===ret.id)targets.set(n.id,{kind:'refund',orderId,returnId:ret.id,refundId:refund.id,evidence:'recorded'})
  }
  return targets
}
