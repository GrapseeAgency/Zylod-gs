import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { TransferEvidenceConflict } from '@/lib/outbound-transfers'
const cent=(amount:number)=>Math.round(amount*100)
export const refundAllocationsSchema = z.array(z.object({
  supplierId:z.string().min(1),
  source:z.enum(['held_seller_proceeds','supplier_external']),
  amount:z.number().positive().finite(),
}).strict()).min(1).max(50)
export type RefundAllocationsInput = z.infer<typeof refundAllocationsSchema>

// Compute the only suppliers and funding balances eligible for this actual
// return. Claim line values bound allocations; discounts/fees are not guessed.
export async function getRefundFunding(tx: Prisma.TransactionClient, ret: {id:string;orderId:string},newRefundId?:string) {
  const lines = await tx.returnRequestItems.findMany({where:{returnRequestId:ret.id}})
  const items = await tx.orderItems.findMany({where:{id:{in:lines.map(l=>l.orderItemId)},subOrder:{orderId:ret.orderId}},select:{id:true,quantity:true,totalPrice:true,subOrder:{select:{supplierId:true}}}})
  if (!lines.length || items.length!==lines.length) throw new TransferEvidenceConflict('Return line ownership cannot be reconciled')
  const claims=new Map<string,number>()
  for(const line of lines){
    const item=items.find(i=>i.id===line.orderItemId)
    if(!item || item.quantity<=0 || line.quantity<=0 || line.quantity>item.quantity) throw new TransferEvidenceConflict('Return line quantities cannot be reconciled')
    const supplier=item.subOrder.supplierId
    claims.set(supplier,(claims.get(supplier)??0)+cent(item.totalPrice*line.quantity/item.quantity))
  }
  const [holds,records,priorRefunds,suppliers] = await Promise.all([
    tx.escrowAccounts.findMany({where:{orderId:ret.orderId,supplierId:{in:[...claims.keys()]}}}),
    tx.refundFundingAllocations.findMany({where:{orderId:ret.orderId}}),
    tx.refunds.findMany({where:{orderId:ret.orderId,status:'processed'},select:{id:true,amount:true}}),
    tx.supplierProfiles.findMany({where:{id:{in:[...claims.keys()]}},select:{id:true,companyName:true}}),
  ])
  // A pre-existing unallocated outgoing transfer is not evidence of who funded
  // it. Finance must reconcile it explicitly before collecting another one.
  if(priorRefunds.some(r=>r.id!==newRefundId&&records.filter(a=>a.refundId===r.id).reduce((n,a)=>n+cent(a.amount),0)!==cent(r.amount))){
    throw new TransferEvidenceConflict('Historical refund funding is missing or inconsistent; reconcile it before recording another transfer')
  }
  return [...claims].map(([supplierId,grossClaim])=>{
    const matching=holds.filter(h=>h.supplierId===supplierId)
    const hold=matching.length===1?matching[0]:null
    const priorClaim=records.filter(a=>a.supplierId===supplierId&&a.returnRequestId===ret.id).reduce((n,a)=>n+cent(a.amount),0)
    const directPrior=records.filter(a=>a.supplierId===supplierId&&a.source==='supplier_external').reduce((n,a)=>n+cent(a.amount),0)
    return {
      supplierId, supplierName:suppliers.find(s=>s.id===supplierId)?.companyName??supplierId,
      escrowAccountId:hold?.id??null,
      claimRemaining:Math.max(0,grossClaim-priorClaim)/100,
      heldAvailable:hold?.status==='held'?Math.max(0,cent(hold.amount))/100:0,
      // The release was an actual supplier credit; verify direct external
      // supplier-funded refunds against that amount, not a platform wallet debit.
      externallyFundable:hold?.status==='released'?Math.max(0,cent(hold.amount)-directPrior)/100:0,
    }
  })
}

export async function allocateRefundFunding(tx: Prisma.TransactionClient, ret:{id:string;orderId:string}, refundId:string, amount:number, allocations:RefundAllocationsInput) {
  if(allocations.some(a=>!Number.isSafeInteger(cent(a.amount))||cent(a.amount)<=0||Math.abs(a.amount-cent(a.amount)/100)>1e-8) ||
     new Set(allocations.map(a=>a.supplierId)).size!==allocations.length ||
     allocations.reduce((n,a)=>n+cent(a.amount),0)!==cent(amount)){
    throw new TransferEvidenceConflict('Each supplier must be unique and allocations must exactly match the refund amount in whole poisha',422)
  }
  const direct=allocations.some(a=>a.source==='supplier_external')
  if(direct&&allocations.length!==1) throw new TransferEvidenceConflict('One direct supplier-to-buyer transfer must have exactly one supplier payer; record distinct transfers separately',422)
  const choices=await getRefundFunding(tx,ret,refundId)
  for(const a of allocations){
    const option=choices.find(o=>o.supplierId===a.supplierId)
    if(!option?.escrowAccountId || cent(a.amount)>cent(option.claimRemaining)) throw new TransferEvidenceConflict('Selected supplier or amount is not eligible for this return',422)
    if(a.source==='held_seller_proceeds'){
      if(cent(a.amount)>cent(option.heldAvailable)) throw new TransferEvidenceConflict('This supplier has insufficient unreleased proceeds; do not debit another supplier or invent funding',422)
      // Exact cents and status check across future DB connectors.
      const changed=await tx.escrowAccounts.updateMany({where:{id:option.escrowAccountId,status:'held',amount:option.heldAvailable},data:{amount:(cent(option.heldAvailable)-cent(a.amount))/100}})
      if(changed.count!==1) throw new TransferEvidenceConflict('Escrow funding changed; reconcile and retry')
    }else if(cent(a.amount)>cent(option.externallyFundable)){
      throw new TransferEvidenceConflict('An externally paid supplier refund requires a reconciled prior release for that supplier',422)
    }
    await tx.refundFundingAllocations.create({data:{refundId,orderId:ret.orderId,returnRequestId:ret.id,supplierId:a.supplierId,source:a.source,amount:a.amount,escrowAccountId:option.escrowAccountId}})
  }
}

// A direct supplier transfer is already funded by the supplier, not an
// additional draw on platform receipts. Legacy unknown funding counts against
// the platform conservatively; its records must not unblock over-allocation.
export async function platformFundedRefundCents(tx:Prisma.TransactionClient,orderId:string){
  const [refunds, allocations]=await Promise.all([
    tx.refunds.findMany({where:{orderId,status:'processed'},select:{id:true,amount:true}}),
    tx.refundFundingAllocations.findMany({where:{orderId},select:{refundId:true,source:true,amount:true}}),
  ])
  return refunds.reduce((sum,r)=>{
    const linked=allocations.filter(a=>a.refundId===r.id)
    const recorded=linked.reduce((n,a)=>n+cent(a.amount),0)
    const direct=recorded===cent(r.amount) ? linked.filter(a=>a.source==='supplier_external').reduce((n,a)=>n+cent(a.amount),0):0
    return sum+Math.max(0,cent(r.amount)-direct)
  },0)
}
