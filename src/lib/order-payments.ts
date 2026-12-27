import type { Prisma } from '@prisma/client'
import { holdEscrowInTx } from '@/lib/escrow'

export class PaymentConflict extends Error {
  constructor(message: string, public status = 409) { super(message) }
}
export const poisha = (n: number) => Math.round(n * 100)
export const validAmount = (n: number) => Number.isFinite(n) && poisha(n) > 0 && Math.abs(n - poisha(n)/100) < 1e-8

export async function outstanding(tx: Prisma.TransactionClient, orderId: string) {
  const order = await tx.orders.findUnique({ where: { id: orderId }, select: { totalAmount: true, buyerId: true, paymentStatus: true, subOrders: { select: { status: true } } } })
  if (!order || !order.subOrders.some(s => s.status !== 'cancelled') || order.paymentStatus === 'refunded') throw new PaymentConflict('Order no longer accepts payment')
  const receipts = await tx.payments.aggregate({ where: { orderId, status: 'success' }, _sum: { amount: true } })
  const received = poisha(receipts._sum.amount ?? 0)
  const total = poisha(order.totalAmount)
  return { order, received, total, remaining: Math.max(0, total - received) }
}
export async function verifyReceipt(tx: Prisma.TransactionClient, orderId: string, amount: number) {
  const s = await outstanding(tx, orderId)
  if (!validAmount(amount) || poisha(amount) > s.remaining) throw new PaymentConflict('Payment amount exceeds the verified remaining order balance or is invalid; reconcile the transfer before recording', 422)
  return s
}
export async function reconcileOrderPayment(tx: Prisma.TransactionClient, orderId: string) {
  const s = await outstanding(tx, orderId)
  const status = s.received >= s.total && s.total > 0 ? 'paid' : s.received > 0 ? 'partial' : 'unpaid'
  await tx.orders.update({ where: { id: orderId }, data: { paymentStatus: status } })
  if (status === 'paid') await holdEscrowInTx(tx, orderId, s.order.buyerId)
  return { status, received: s.received / 100, remaining: s.remaining / 100 }
}

/** A real incoming provider receipt cannot fund both an order and wallet. */
export async function assertNotCreditedAsTopup(tx: Prisma.TransactionClient, reference: string) {
  if (await tx.walletTopups.findFirst({where:{status:'credited',OR:[{reference},{gatewayTrxId:reference}]},select:{id:true}})) throw new PaymentConflict('Transfer reference has already credited a wallet')
}
export async function assertNotCreditedAsOrder(tx: Prisma.TransactionClient, reference: string) {
  if (await tx.payments.findFirst({where:{status:'success',transactionId:reference},select:{id:true}})) throw new PaymentConflict('Transfer reference has already paid an order')
}
