import type { PrismaClient, Prisma } from '@prisma/client'
import {readBuyerWalletDebitEvidence} from './buyer-wallet-debit-evidence'
type Tx = Prisma.TransactionClient
const cents = (n:number) => Math.round(n*100)

// A fully paid order can contain multiple receipts. Only fresh, specifically reviewed
// fiat amounts or a matched currency-stamped checkout debit establish BDT funding.
// A single stamped final installment must not relabel earlier unstamped receipts.
async function allReceiptsInBdt(tx:Tx,orderId:string,buyerId:string){
 const rows=await tx.payments.findMany({where:{orderId,status:'success'},select:{id:true,orderId:true,amount:true,method:true,status:true,paidAt:true,transactionId:true,gatewayResponse:true}})
 if(!rows.length)return false
 const wallet=await readBuyerWalletDebitEvidence(tx,orderId,buyerId,rows)
 return rows.every(p=>{
  if(wallet.has(p.id))return true
  if(!p.transactionId||!['bank_transfer','mobile_banking','cod'].includes(p.method))return false
  try{const v=JSON.parse(p.gatewayResponse??'null')?.verification
   return v?.action==='verify'&&['seller','admin'].includes(v.actorType)&&typeof v.actorId==='string'&&!!v.actorId&&v.paymentId===p.id&&v.orderId===orderId&&v.denomination==='BDT'&&v.denominatedAmount===p.amount&&Number.isSafeInteger(Math.round(p.amount*100))&&p.amount>0&&Math.abs(p.amount-Math.round(p.amount*100)/100)<=1e-8
  }catch{return false}
 })
}

/** Only place holds against fully verified, funded consideration. A platform-funded
 * promotion needs a real funding ledger before it can promise seller money above receipts.
 * A partial payment can never be represented as fully held supplier proceeds. */
export async function holdEscrowInTx(tx: Tx, orderId: string, buyerId: string, fundingCurrency?:'BDT'): Promise<number> {
  const order = await tx.orders.findUnique({ where: { id: orderId }, select: { totalAmount: true, paymentStatus:true } })
  if (!order || order.paymentStatus !== 'paid') return 0
  if (await tx.escrowAccounts.findFirst({where:{orderId},select:{id:true}})) return 0
  const receipts = await tx.payments.aggregate({where:{orderId,status:'success'},_sum:{amount:true}})
  const proceeds = await tx.subOrders.findMany({where:{orderId,status:{not:'cancelled'}},select:{supplierId:true,subtotal:true}})
  const totals = new Map<string,number>()
  for (const row of proceeds) totals.set(row.supplierId,(totals.get(row.supplierId)??0)+cents(row.subtotal))
  const verified = cents(receipts._sum.amount??0)
  if (verified < cents(order.totalAmount) || verified < [...totals.values()].reduce((a,b)=>a+b,0)) return 0
  if (!totals.size) return 0
  const currency=fundingCurrency??(await allReceiptsInBdt(tx,orderId,buyerId)?'BDT':null)
  await tx.escrowAccounts.createMany({data:[...totals].map(([supplierId,amount])=>({orderId,buyerId,supplierId,amount:amount/100,status:'held',fundingCurrency:currency}))})
  return totals.size
}
export async function holdEscrow(db: PrismaClient,orderId:string,buyerId:string) {
  return db.$transaction(tx=>holdEscrowInTx(tx,orderId,buyerId))
}
