import { platformFundedRefundCents } from '@/lib/refund-funding'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireUserType } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { holdEscrowInTx } from '@/lib/escrow'
import { postBdtCredit, WalletFundingConflict } from '@/lib/payments/bdt-wallet-credit'
import { sendNotification } from '@/lib/notifications'

const schema = z.object({ subOrderId: z.string().min(1) }).strict()
class ConfirmationError extends Error {
  constructor(message: string, public status = 409) { super(message) }
}
const cent = (n:number) => Math.round(n*100)

export async function POST(request: NextRequest, {params}: {params:Promise<{id:string}>}) {
  const auth = await requireUserType(request,['buyer'])
  if (!auth.authenticated || !auth.user) return NextResponse.json({error:'Buyer authentication required'}, {status:401})
  const rl=checkRateLimit(request,'buyer-confirm-receipt',20,60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  const body=schema.safeParse(await request.json().catch(()=>null))
  if (!body.success) return NextResponse.json({error:'Shipment is required'}, {status:400})
  const {id}=await params, userId=auth.user.id, subOrderId=body.data.subOrderId
  try {
    const data = await db.$transaction(async tx => {
      const order=await tx.orders.findFirst({where:{id,buyerId:userId},include:{subOrders:true}})
      const shipment=order?.subOrders.find(s=>s.id===subOrderId)
      if (!order || !shipment) throw new ConfirmationError('Shipment not found',404)
      if (!['delivered','returned'].includes(shipment.status) || order.paymentStatus!=='paid') throw new ConfirmationError('Only a delivered or physically returned, fully paid shipment can be confirmed')
      if (await tx.complaints.findFirst({where:{orderId:id,status:{in:['open','in_review']},OR:[{subOrderId:null},{subOrderId:{in:order.subOrders.filter(s=>s.supplierId===shipment.supplierId).map(s=>s.id)}}]},select:{id:true}})) throw new ConfirmationError('A reported dispute must be resolved before settlement')
      if (await tx.returnRequests.findFirst({where:{orderId:id,status:{in:['pending','approved'] }},select:{id:true}})) throw new ConfirmationError('An open return must be resolved before settlement')
      const prior=await tx.auditLogs.findFirst({where:{action:'buyer_receipt_confirmed',entityType:'subOrders',entityId:subOrderId,actorId:userId}})
      const supplierId=shipment.supplierId
      if(shipment.status==='returned'){
        const returns=await tx.returnRequests.findMany({where:{orderId:id,status:'refunded'},select:{id:true}})
        const receipts=await tx.returnReceipts.findMany({where:{supplierId,returnRequestId:{in:returns.map(r=>r.id)}},select:{returnRequestId:true}})
        const lines=await tx.returnRequestItems.findMany({where:{returnRequestId:{in:receipts.map(r=>r.returnRequestId)}}})
        const items=await tx.orderItems.findMany({where:{subOrderId},select:{id:true,quantity:true}})
        if(!items.length||items.some(i=>lines.filter(l=>l.orderItemId===i.id).reduce((n,l)=>n+Math.round(l.quantity*1000),0)<Math.round(i.quantity*1000))) throw new ConfirmationError('Physical return and refund evidence is incomplete')
      }
      const matching=order.subOrders.filter(s=>s.supplierId===supplierId&&s.status!=='cancelled')
      const confirmations=await tx.auditLogs.findMany({where:{action:'buyer_receipt_confirmed',entityType:'subOrders',entityId:{in:matching.map(s=>s.id)},actorId:userId},select:{entityId:true}})
      const confirmedIds=new Set([...confirmations.map(c=>c.entityId),subOrderId])
      // Delivery is not buyer acceptance. For a supplier with several shipments,
      // release their aggregate hold only after all have been accepted.
      const allConfirmed=matching.every(s=>['delivered','returned'].includes(s.status)&&confirmedIds.has(s.id))
      if (!prior) await tx.auditLogs.create({data:{actorId:userId,action:'buyer_receipt_confirmed',entityType:'subOrders',entityId:subOrderId,metadata:JSON.stringify({orderId:id,supplierId})}})
      if (!allConfirmed) return {confirmed:true,releasedAmount:0,settlementStatus:'awaiting_other_receipts',reason:'Other shipments from this supplier await receipt confirmation',notifyUserId:null}
      await holdEscrowInTx(tx,id,userId)
      const [holds,received,refunded]=await Promise.all([
        tx.escrowAccounts.findMany({where:{orderId:id,status:{in:['held','released']}}}),
        tx.payments.aggregate({where:{orderId:id,status:'success'},_sum:{amount:true}}),
        platformFundedRefundCents(tx,id),
      ])
      const sellerRows=holds.filter(h=>h.supplierId===supplierId)
      const held=sellerRows.filter(h=>h.status==='held')
      const allocated=holds.reduce((sum,h)=>sum+cent(h.amount),0)
      if (!sellerRows.length || allocated>cent(received._sum.amount??0)-refunded) {
        return {confirmed:true,releasedAmount:0,settlementStatus:'held_for_reconciliation',settlementCode:'funding_requires_review',reason:'Receipt confirmed; marketplace finance must reconcile the funded settlement before release.',notifyUserId:null}
      }
      if (!held.length) return {confirmed:true,releasedAmount:0,settlementStatus:'already_released',reason:'Settlement already released',notifyUserId:null}
      if(held.some(row=>row.fundingCurrency!=='BDT'))return {confirmed:true,releasedAmount:0,settlementStatus:'held_for_reconciliation',settlementCode:'funding_currency_unconfirmed',reason:'Receipt confirmed. The supplier hold has no confirmed BDT funding; no wallet credit was posted.',notifyUserId:null}
      const profile=await tx.supplierProfiles.findUnique({where:{id:supplierId},select:{userId:true}})
      if (!profile) throw new ConfirmationError('Supplier settlement profile unavailable')
      const amount=held.reduce((sum,h)=>sum+cent(h.amount),0)/100
      let posted:Awaited<ReturnType<typeof postBdtCredit>>|null=null
      if(amount>0){
        try{posted=await postBdtCredit(tx,{userId:profile.userId,currency:'BDT',amount})}
        catch(error){
          if(!(error instanceof WalletFundingConflict))throw error
          // Buyer acknowledgment is real. Leave funded holds intact rather
          // than turning BDT into another denomination or concealing receipt.
          return {confirmed:true,releasedAmount:0,settlementStatus:'held_for_reconciliation',settlementCode:error.code,reason:'Receipt confirmed. Supplier settlement remains held for account reconciliation.',notifyUserId:null}
        }
      }
      const changed=await tx.escrowAccounts.updateMany({where:{id:{in:held.map(h=>h.id)},status:'held'},data:{status:'released',releasedAt:new Date()}})
      if(changed.count!==held.length) throw new ConfirmationError('Settlement concurrently changed; retry')
      if(!posted)return {confirmed:true,releasedAmount:0,settlementStatus:'no_proceeds_remaining',reason:'All held supplier proceeds were allocated to recorded refunds',notifyUserId:null}
      await tx.walletTransactions.create({data:{walletId:posted.walletId,type:'payout',postingCurrency:'BDT',amount,balanceAfter:posted.balanceAfter,description:'Buyer-confirmed escrow release',relatedEntityId:id}})
      await tx.auditLogs.create({data:{actorId:userId,action:'escrow_buyer_confirmed_release',entityType:'orders',entityId:id,metadata:JSON.stringify({supplierId,amount,subOrderId})}})
      return {confirmed:true,releasedAmount:amount,settlementStatus:'released',reason:'Supplier wallet credited',notifyUserId:profile.userId}
    })
    if (data.notifyUserId) void sendNotification({userId:data.notifyUserId,type:'payment',title:'Buyer confirmed receipt',body:'Verified funds were released to your marketplace wallet.',relatedEntityId:id})
    return NextResponse.json({success:true,data:{confirmed:data.confirmed,releasedAmount:data.releasedAmount,settlementStatus:data.settlementStatus,...(data.settlementCode?{settlementCode:data.settlementCode}:{}),message:data.reason}})
  } catch(error) {
    if(error instanceof ConfirmationError) return NextResponse.json({error:error.message},{status:error.status})
    console.error('Buyer receipt confirmation failed',error)
    return NextResponse.json({error:'Unable to confirm shipment'},{status:500})
  }
}
