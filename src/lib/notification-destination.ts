import {readRfqOutcome,rfqOutcomeLink,type RfqOutcome} from './rfq-notification-route'

export type RefundTarget=
 | {kind:'refund';orderId:string;returnId:string;refundId:string;evidence:'recorded'}
 | {kind:'return';orderId:string;returnId:string;evidence:'recorded'}
 | {kind:'notice_only';evidence:'recorded'}
export type ServiceTarget =
 | {kind:'sample';id:string;evidence:'recorded'|'legacy_exact_reference'}
 | {kind:'inspection';id:string;orderId:string;evidence:'recorded'|'legacy_exact_reference'}
export type ComplaintTarget =
 | {kind:'complaint';id:string;evidence:'recorded'|'legacy_exact_reference'}
 | {kind:'shipment';orderId:string;shipmentId:string;evidence:'recorded'|'legacy_exact_reference'}
 | {kind:'notice_only';evidence:'recorded'|'legacy_exact_reference'}
export type RfqRevisionTarget =
 | {rfqId:string;quoteId:string;revision:number;revisionRequestId:string;event:'requested'|'declined'|'revised';evidence:'recorded'}
 | {rfqId:string;evidence:'legacy_exact_request'}
export type NoticeDestination={page:string;params?:Record<string,string>}
type TargetFields={refundTarget?:unknown;complaintTarget?:unknown;serviceTarget?:unknown;rfqRevisionTarget?:unknown;rfqOutcome?:unknown;unavailableTypedTarget?:boolean}
type LegacyFields={type?:string;relatedId?:string|null;relatedShipmentId?:string|null;relatedPaymentId?:string|null;actionUrl?:string|null}
const id=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0
export function readRefundTarget(value:unknown):RefundTarget|null{
  if(!value||typeof value!=='object')return null
  const v=value as Record<string,unknown>
  if(v.evidence!=='recorded')return null
  if(v.kind==='notice_only')return {kind:'notice_only',evidence:'recorded'}
  if(!id(v.orderId)||!id(v.returnId))return null
  if(v.kind==='return'&&v.refundId==null)return {kind:'return',orderId:v.orderId,returnId:v.returnId,evidence:'recorded'}
  if(v.kind==='refund'&&id(v.refundId))return {kind:'refund',orderId:v.orderId,returnId:v.returnId,refundId:v.refundId,evidence:'recorded'}
  return null
}
export function readComplaintTarget(value:unknown):ComplaintTarget|null{
  if(!value||typeof value!=='object')return null
  const v=value as Record<string,unknown>
  if(v.evidence!=='recorded'&&v.evidence!=='legacy_exact_reference')return null
  if(v.kind==='complaint'&&id(v.id))return {kind:'complaint',id:v.id,evidence:v.evidence}
  if(v.kind==='shipment'&&id(v.orderId)&&id(v.shipmentId))return {kind:'shipment',orderId:v.orderId,shipmentId:v.shipmentId,evidence:v.evidence}
  if(v.kind==='notice_only')return {kind:'notice_only',evidence:v.evidence}
  return null
}
export function readServiceTarget(value:unknown):ServiceTarget|null{
  if(!value||typeof value!=='object')return null
  const v=value as Record<string,unknown>
  if(!id(v.id)||(v.evidence!=='recorded'&&v.evidence!=='legacy_exact_reference'))return null
  if(v.kind==='sample')return {kind:'sample',id:v.id,evidence:v.evidence}
  if(v.kind==='inspection'&&id(v.orderId))return {kind:'inspection',id:v.id,orderId:v.orderId,evidence:v.evidence}
  return null
}
export function readRfqRevisionTarget(value:unknown):RfqRevisionTarget|null{
  if(!value||typeof value!=='object')return null
  const v=value as Record<string,unknown>
  if(!id(v.rfqId))return null
  if(v.evidence==='legacy_exact_request')return {rfqId:v.rfqId,evidence:v.evidence}
  if(v.evidence!=='recorded'||!id(v.quoteId)||!id(v.revisionRequestId)||typeof v.revision!=='number'||!Number.isSafeInteger(v.revision)||v.revision<0||!(v.event==='requested'||v.event==='declined'||v.event==='revised'))return null
  return {rfqId:v.rfqId,quoteId:v.quoteId,revision:v.revision,revisionRequestId:v.revisionRequestId,event:v.event,evidence:v.evidence}
}
export function typedNoticeFields(v:TargetFields):{refundTarget:RefundTarget|null;complaintTarget:ComplaintTarget|null;serviceTarget:ServiceTarget|null;rfqRevisionTarget:RfqRevisionTarget|null;rfqOutcome:RfqOutcome|null;unavailableTypedTarget:boolean}{
  const refundTarget=readRefundTarget(v.refundTarget),complaintTarget=readComplaintTarget(v.complaintTarget),serviceTarget=readServiceTarget(v.serviceTarget),rfqRevisionTarget=readRfqRevisionTarget(v.rfqRevisionTarget),rfqOutcome=readRfqOutcome(v.rfqOutcome)
  return {refundTarget,complaintTarget,serviceTarget,rfqRevisionTarget,rfqOutcome,unavailableTypedTarget:!!v.unavailableTypedTarget||v.refundTarget!=null&&!refundTarget||v.complaintTarget!=null&&!complaintTarget||v.serviceTarget!=null&&!serviceTarget||v.rfqRevisionTarget!=null&&!rfqRevisionTarget||v.rfqOutcome!=null&&!rfqOutcome}
}
export function hasTypedNoticeTarget(v:TargetFields){
  return !!v.unavailableTypedTarget||v.refundTarget!=null||v.complaintTarget!=null||v.serviceTarget!=null||v.rfqRevisionTarget!=null||v.rfqOutcome!=null
}
export function typedNoticeDestination(v:TargetFields,userType?:string|null):NoticeDestination|null{
  const target=typedNoticeFields(v)
  // Conflicting or malformed typed relations are not a reason to guess a
  // generic legacy route. Let the recipient inspect the actual notice.
  const count=Number(!!target.refundTarget)+Number(!!target.complaintTarget)+Number(!!target.serviceTarget)+Number(!!target.rfqRevisionTarget)+Number(!!target.rfqOutcome)
  if(target.unavailableTypedTarget||count!==1)return null
  const refund=target.refundTarget
  if(refund){
    if(userType!=='buyer'||refund.kind==='notice_only')return null
    const params:Record<string,string>={returnId:refund.returnId,orderId:refund.orderId,source:refund.kind==='refund'?'refund-notification':'return-notification'}
    if(refund.kind==='refund')params.notifiedRefundId=refund.refundId
    return {page:'return-detail',params}
  }
  const complaint=target.complaintTarget
  if(complaint){
    if(complaint.kind==='complaint'&&(userType==='buyer'||userType==='admin'))return {page:userType==='admin'?'admin-complaints':'buyer-complaints',params:{complaintId:complaint.id}}
    if(complaint.kind==='shipment'&&userType==='supplier')return {page:'seller-order-detail',params:{orderId:complaint.orderId,subOrderId:complaint.shipmentId}}
    return null
  }
  const service=target.serviceTarget
  if(service){
    if(service.kind==='sample'){
      if(userType==='buyer')return {page:'my-samples',params:{sampleId:service.id}}
      if(userType==='supplier')return {page:'supplier-samples',params:{sampleId:service.id}}
    }else{
      if(userType==='buyer')return {page:'order-detail',params:{orderId:service.orderId,inspectionId:service.id}}
      if(userType==='admin')return {page:'admin-inspections',params:{inspectionId:service.id,orderId:service.orderId}}
    }
    return null
  }
  const revision=target.rfqRevisionTarget
  if(revision){
    if(userType!=='buyer'&&userType!=='supplier')return null
    const params:Record<string,string>={rfqId:revision.rfqId,source:'revision-notification'}
    if(revision.evidence==='recorded'){
      params.quoteId=revision.quoteId
      params.quoteRevision=String(revision.revision)
      params.revisionRequestId=revision.revisionRequestId
      params.revisionEvent=revision.event
    }
    return {page:userType==='supplier'?'customer-rfq-inbox':'rfq-list',params}
  }
  return rfqOutcomeLink(target.rfqOutcome,userType)
}
export function typedNoticeActionLabel(v:TargetFields,userType?:string|null):string|null{
  if(!typedNoticeDestination(v,userType))return hasTypedNoticeTarget(v)?'Back to notifications':null
  const refund=readRefundTarget(v.refundTarget)
  if(refund)return refund.kind==='refund'?'View this recorded refund':'View this return decision'
  const complaint=readComplaintTarget(v.complaintTarget)
  if(complaint)return complaint.kind==='shipment'?'View related shipment':'View recorded complaint'
  const service=readServiceTarget(v.serviceTarget)
  if(service)return service.kind==='sample'?'View this sample request':'View this inspection request'
  const revision=readRfqRevisionTarget(v.rfqRevisionTarget)
  if(revision)return revision.evidence==='recorded'?'View this RFQ quote':'View this RFQ request'
  return 'View this RFQ quote'
}

/** Earlier notices without typed service/RFQ evidence may still be ordinary
 * orders, payments or support messages. Verify their actual stored destination
 * before navigating on the viewer's explicit click; do not guess from titles,
 * text or a bare opaque reference. */
export function needsLegacyNoticeVerification(v:LegacyFields){
  return id(v.relatedId)&&(['order','payment','system','order-update'].includes(v.type??'')||(v.type==='delivery'&&!!v.relatedShipmentId)||!!v.actionUrl?.includes('/orders/'))
}
async function actualRecord(path:string,expected:string){
  try{
    const res=await fetch(path,{credentials:'include'})
    const j=await res.json().catch(()=>null)
    return res.ok&&j?.success&&j.data?.id===expected?j.data:null
  }catch{return null}
}
export async function verifiedLegacyNoticeDestination(v:LegacyFields,userType?:string|null):Promise<NoticeDestination|null>{
  if(!id(v.relatedId))return null
  const related=v.relatedId,path=encodeURIComponent(related)
  if(v.type==='system'&&!v.actionUrl?.includes('/orders/')){
    if(userType==='supplier')return await actualRecord('/api/supplier/support/'+path,related)?{page:'seller-ticket-detail',params:{id:related}}:null
    if(userType==='buyer')return await actualRecord('/api/support/tickets/'+path,related)?{page:'ticket-detail',params:{id:related}}:null
    if(userType==='admin'){
      const [buyer,seller]=await Promise.all([actualRecord('/api/support/tickets/'+path,related),actualRecord('/api/supplier/support/'+path,related)])
      if(!!buyer===!!seller)return null
      return {page:'admin-support-tickets',params:{rail:buyer?'buyer':'seller',ticketId:related}}
    }
    return null
  }
  if(userType!=='buyer'&&userType!=='supplier')return null
  const order=await actualRecord((userType==='supplier'?'/api/supplier/orders/':'/api/orders/')+path,related)
  if(!order)return null
  if(v.relatedShipmentId&&(!Array.isArray(order.subOrders)||!order.subOrders.some((s:{id?:string})=>s.id===v.relatedShipmentId)))return null
  const params:Record<string,string>={orderId:related}
  if(v.relatedShipmentId)params.subOrderId=v.relatedShipmentId
  if(userType==='buyer'&&v.relatedPaymentId)params.payment=v.relatedPaymentId
  return {page:userType==='supplier'?'seller-order-detail':'order-detail',params}
}
