import { Prisma, type complaints } from '@prisma/client'
import { checkoutTransaction } from '@/lib/checkout-write'
import { supportRequestHash } from '@/lib/support-ticket-filing-receipt'

export const supportsCommercialComplaintRetry = (category: string, orderId?: string) =>
  !!orderId && ['order_issue', 'product_quality', 'delivery'].includes(category)

export class ComplaintFilingError extends Error {
  constructor(readonly status: number, message: string, readonly existingComplaintId: string | null = null) {
    super(message)
  }
}

type Intent = { category: string; title: string; description: string; orderId: string; subOrderId: string | null }
type FilingReceipt = Pick<complaints, 'id' | 'orderId' | 'subOrderId' | 'category' | 'status'> & { createdAt: string }
const scope = { action: 'commercial_complaint_filed', entityType: 'complaints' }

/** Only the explicit order-linked commercial filing rail records a retry
 * receipt. No prior unkeyed request is inferred from matching content. */
export async function fileCommercialComplaint(buyerId: string, key: string, intent: Intent) {
  const hash = supportRequestHash(intent)
  return checkoutTransaction(true, async tx => {
    const prior = await tx.$queryRaw<Array<{ entityId: string | null; metadata: string | null }>>(Prisma.sql`
      SELECT entityId,metadata FROM auditLogs WHERE actorId=${buyerId} AND action=${scope.action} AND entityType=${scope.entityType}
        AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.complaintRequestKey')=${key}
    `)
    if (prior.length) {
      let saved: { filingReceiptVersion?: number; complaintRequestKey?: string; complaintRequestHash?: string; filingReceipt?: FilingReceipt }
      if (prior.length !== 1) throw new ComplaintFilingError(409, 'Earlier complaint filing evidence is ambiguous. Review your complaint history.')
      try { saved = JSON.parse(prior[0].metadata || '') } catch {
        throw new ComplaintFilingError(409, 'Earlier complaint filing evidence is unavailable. Review your complaint history.')
      }
      const receipt = saved?.filingReceipt
      if (saved?.filingReceiptVersion !== 1 || saved.complaintRequestKey !== key || !receipt ||
          receipt.id !== prior[0].entityId || !receipt.id || typeof receipt.orderId !== 'string' ||
          !(receipt.subOrderId === null || typeof receipt.subOrderId === 'string') ||
          typeof receipt.category !== 'string' || receipt.status !== 'open' || typeof receipt.createdAt !== 'string')
        throw new ComplaintFilingError(409, 'Earlier complaint filing evidence is unavailable. Review your complaint history.')
      if (saved.complaintRequestHash !== hash)
        throw new ComplaintFilingError(409, 'This complaint key already records a different request. Use a new key for a deliberately new complaint.', receipt.id)
      const row = await tx.complaints.findFirst({ where: { id: receipt.id, buyerId } })
      if (!row) throw new ComplaintFilingError(409, 'Earlier complaint is unavailable. Review your complaint history.', receipt.id)
      return { row, receipt, replayed: true, orderNumber: null }
    }
    // Preserve the established actual order/shipment context validation for
    // new filings. Recovery needs the receipt, not a re-creation of old terms.
    const order = await tx.orders.findUnique({
      where: { id: intent.orderId },
      select: { buyerId: true, orderNumber: true },
    })
    if (!order) throw new ComplaintFilingError(404, 'Order not found')
    if (order.buyerId !== buyerId) throw new ComplaintFilingError(403, 'Not authorized')
    if (intent.subOrderId) {
      const shipment = await tx.subOrders.findUnique({ where: { id: intent.subOrderId }, select: { orderId: true } })
      if (!shipment || shipment.orderId !== intent.orderId) throw new ComplaintFilingError(400, 'Sub-order does not belong to this order')
    }
    const row = await tx.complaints.create({ data: { buyerId, ...intent, status: 'open' } })
    const receipt: FilingReceipt = { id: row.id, orderId: row.orderId, subOrderId: row.subOrderId,
      category: row.category, status: row.status, createdAt: row.createdAt.toISOString() }
    await tx.auditLogs.create({ data: { actorId: buyerId, ...scope, entityId: row.id,
      metadata: JSON.stringify({ filingReceiptVersion: 1, complaintRequestKey: key, complaintRequestHash: hash, filingReceipt: receipt }) } })
    return { row, receipt, replayed: false, orderNumber: order.orderNumber }
  })
}
