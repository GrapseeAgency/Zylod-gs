import type { PrismaClient, Prisma } from '@prisma/client'
type Tx = Prisma.TransactionClient
const cents = (n:number) => Math.round(n*100)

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
  await tx.escrowAccounts.createMany({data:[...totals].map(([supplierId,amount])=>({orderId,buyerId,supplierId,amount:amount/100,status:'held',fundingCurrency:fundingCurrency??null}))})
  return totals.size
}
export async function holdEscrow(db: PrismaClient,orderId:string,buyerId:string) {
  return db.$transaction(tx=>holdEscrowInTx(tx,orderId,buyerId))
}
