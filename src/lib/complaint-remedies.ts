import type { Prisma, complaints } from '@prisma/client'
import { db } from '@/lib/db'

export type LinkedComplaintTransfer = {
  id:string
  rail:'return_refund'|'cancellation_refund'
  amount:number
  method:string
  reference:string
  settledAt:string
  scopeAmount:number|null
}
export type ComplaintRemedy =
  | {kind:'review_only';transfers:[]}
  | {kind:'recorded_external_refunds';transfers:LinkedComplaintTransfer[]}

export class ComplaintRemedyError extends Error {}
const cent=(n:number)=>Math.round(n*100)

/** Only a real, already processed external refund for this buyer/order and
 * the actual (optional) shipment scope can be linked to the decision.
 * Linking is NOT another transfer, payout, or acceptance of a new liability. */
export async function complaintRemedyOptions(tx:Prisma.TransactionClient,complaint:Pick<complaints,'orderId'|'subOrderId'|'buyerId'>):Promise<LinkedComplaintTransfer[]>{
  if(!complaint.orderId)return []
  const order=await tx.orders.findFirst({where:{id:complaint.orderId,buyerId:complaint.buyerId},select:{id:true}})
  if(!order)return []
  const shipment=complaint.subOrderId?await tx.subOrders.findFirst({where:{id:complaint.subOrderId,orderId:order.id},select:{id:true,supplierId:true}}):null
  if(complaint.subOrderId&&!shipment)return []
  const [returns,cancellation]=await Promise.all([
    tx.returnRequests.findMany({where:{orderId:order.id,buyerId:complaint.buyerId,status:'refunded'},select:{id:true}}),
    tx.outboundTransferRecords.findUnique({where:{rail_ledgerEntryId:{rail:'cancellation_refund',ledgerEntryId:order.id}}}),
  ])
  const refunds=await tx.refunds.findMany({where:{orderId:order.id,buyerId:complaint.buyerId,status:'processed',returnRequestId:{in:returns.map(r=>r.id)}},select:{id:true,amount:true,returnRequestId:true}})
  const ids=refunds.map(r=>r.id)
  const [transfers,allocations,shipmentItems]=await Promise.all([
    tx.outboundTransferRecords.findMany({where:{rail:'return_refund',ledgerEntryId:{in:ids},beneficiaryUserId:complaint.buyerId}}),
    tx.refundFundingAllocations.findMany({where:{refundId:{in:ids}}}),
    shipment?tx.orderItems.findMany({where:{subOrderId:shipment.id},select:{id:true}}):Promise.resolve([] as {id:string}[]),
  ])
  const scopedLines=shipment?await tx.returnRequestItems.findMany({where:{returnRequestId:{in:returns.map(r=>r.id)},orderItemId:{in:shipmentItems.map(i=>i.id)}},select:{returnRequestId:true}}):[]
  const options:LinkedComplaintTransfer[]=[]
  for(const transfer of transfers){
    const refund=refunds.find(r=>r.id===transfer.ledgerEntryId)
    const funding=allocations.filter(a=>a.refundId===transfer.ledgerEntryId)
    if(!refund||cent(refund.amount)!==cent(transfer.amount)||funding.reduce((n,a)=>n+cent(a.amount),0)!==cent(refund.amount))continue
    const scopeAmount=shipment?funding.filter(a=>a.supplierId===shipment.supplierId).reduce((n,a)=>n+cent(a.amount),0)/100:null
    if(shipment&&(!scopedLines.some(l=>l.returnRequestId===refund.returnRequestId)||!scopeAmount))continue
    options.push({id:transfer.id,rail:'return_refund',amount:transfer.amount,method:transfer.method,reference:transfer.reference,settledAt:transfer.settledAt.toISOString(),scopeAmount})
  }
  let cancellationScope:string[]=[]
  if(cancellation?.scopeJson)try{
    const s=JSON.parse(cancellation.scopeJson)
    if(Array.isArray(s.cancelledSubOrderIds)&&s.cancelledSubOrderIds.every((id:unknown)=>typeof id==='string'))cancellationScope=s.cancelledSubOrderIds
  }catch{/* A missing scope is not evidence. */}
  if(cancellation&&cancellation.beneficiaryUserId===complaint.buyerId&&cancellationScope.length>0&&(!shipment||cancellationScope.includes(shipment.id))){
    options.push({id:cancellation.id,rail:'cancellation_refund',amount:cancellation.amount,method:cancellation.method,reference:cancellation.reference,settledAt:cancellation.settledAt.toISOString(),scopeAmount:null})
  }
  return options
}

/** Read the immutable, minimal link saved as part of the actual decision.
 * Older decisions have no structured claim and remain null. No private
 * source statement identifier or account details are returned. */
export async function linkedComplaintRemedies(ids:string[]){
  const rows=await db.auditLogs.findMany({where:{entityType:'complaints',action:'complaint_reviewed',entityId:{in:ids}},orderBy:{createdAt:'desc'},select:{entityId:true,metadata:true}})
  const map=new Map<string,ComplaintRemedy>()
  for(const row of rows){
    if(!row.entityId||map.has(row.entityId)||!row.metadata)continue
    try{
      const data=JSON.parse(row.metadata)
      if(data.action==='resolve'&&data.remedy?.kind==='review_only') map.set(row.entityId,{kind:'review_only',transfers:[]})
      if(data.action==='resolve'&&data.remedy?.kind==='recorded_external_refunds'&&Array.isArray(data.remedy.transfers)){
        const transfers=data.remedy.transfers.filter((t:LinkedComplaintTransfer)=>t&&typeof t.id==='string'&&['return_refund','cancellation_refund'].includes(t.rail)&&typeof t.amount==='number'&&typeof t.reference==='string'&&typeof t.settledAt==='string').map((t:LinkedComplaintTransfer)=>({id:t.id,rail:t.rail,amount:t.amount,method:t.method,reference:t.reference,settledAt:t.settledAt,scopeAmount:t.scopeAmount??null}))
        if(transfers.length)map.set(row.entityId,{kind:'recorded_external_refunds',transfers})
      }
    }catch{/* Malformed historical audit metadata is not a remedy. */}
  }
  return map
}
