import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

type Evidence = 'recorded' | 'legacy_exact_reference'
export type ComplaintNoticeTarget =
  | { kind: 'complaint'; id: string; evidence: Evidence }
  | { kind: 'shipment'; orderId: string; shipmentId: string; evidence: Evidence }
  | { kind: 'notice_only'; evidence: Evidence }
export type ComplaintTargetKind = ComplaintNoticeTarget['kind']
type Notice = {
  id: string; type: string; relatedEntityId: string | null; relatedShipmentId: string | null;
  relatedPaymentId: string | null; relatedQuoteId: string | null; relatedQuoteRevision: number | null;
  relatedQuoteDecision: string | null; relatedServiceKind: string | null; relatedServiceOrderId: string | null;
  relatedRfqRevisionRequestId: string | null; relatedRfqRevisionEvent: string | null;
  relatedComplaintTargetKind: string | null; relatedComplaintOrderId: string | null;
}
type Recipient = { id: string; userType: string }
const candidate = (row: Notice) => row.type === 'system' && !!row.relatedEntityId &&
  row.relatedPaymentId === null && row.relatedQuoteId === null && row.relatedQuoteRevision === null &&
  row.relatedQuoteDecision === null && row.relatedServiceKind === null && row.relatedServiceOrderId === null &&
  row.relatedRfqRevisionRequestId === null && row.relatedRfqRevisionEvent === null

/** Current persisted exact target. A parent-level seller notice does not
 * acquire an arbitrary shipment destination even if one exists today. */
export function recordedComplaintTarget(row: Notice): ComplaintNoticeTarget | null {
  if (!candidate(row) || !row.relatedEntityId) return null
  if (row.relatedComplaintTargetKind === 'complaint' && row.relatedComplaintOrderId === null && row.relatedShipmentId === null)
    return { kind: 'complaint', id: row.relatedEntityId, evidence: 'recorded' }
  if (row.relatedComplaintTargetKind === 'shipment' && row.relatedComplaintOrderId && row.relatedShipmentId)
    return { kind: 'shipment', orderId: row.relatedComplaintOrderId, shipmentId: row.relatedShipmentId, evidence: 'recorded' }
  if (row.relatedComplaintTargetKind === 'notice_only' || row.relatedComplaintTargetKind === 'shipment' || row.relatedComplaintTargetKind === 'complaint')
    return { kind: 'notice_only', evidence: 'recorded' }
  return null
}

/** Prior notices already have exact complaint IDs. Use only actual matching
 * commercial records, existing recipient context and persisted shipment
 * evidence. Competing generic system references remain unresolved.
 * No complaint narrative, decision or evidence is fetched for this purpose. */
export async function resolveComplaintNoticeTargets(rows: Notice[], recipient: Recipient) {
  const targets = new Map<string, ComplaintNoticeTarget>()
  const legacy: Notice[] = []
  for (const row of rows) {
    const recorded = recordedComplaintTarget(row)
    if (recorded) { targets.set(row.id, recorded); continue }
    if (candidate(row) && row.relatedComplaintTargetKind === null && row.relatedComplaintOrderId === null) legacy.push(row)
  }
  const ids = [...new Set(legacy.flatMap(row => row.relatedEntityId ? [row.relatedEntityId] : []))]
  if (!ids.length) return targets
  const complaints = await db.complaints.findMany({
    where: { id: { in: ids }, orderId: { not: null }, category: { in: ['order_issue', 'product_quality', 'delivery'] },
      ...(recipient.userType === 'buyer' ? { buyerId: recipient.id } : {}) },
    select: { id: true, buyerId: true, orderId: true, subOrderId: true },
  })
  const actual = complaints.map(row => row.id)
  if (!actual.length) return targets
  const elsewhere = await db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id FROM supportTickets WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM sellerSupportTickets WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM sellerCustomerQueries WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM rfqRequests WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM reportedUsers WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM sellerVerificationDocuments WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM orders WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM returnRequests WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM sampleOrders WHERE id IN (${Prisma.join(actual)})
    UNION SELECT id FROM inspectionRequests WHERE id IN (${Prisma.join(actual)})
  `)
  const ambiguous = new Set(elsewhere.map(row => row.id))
  const byId = new Map(complaints.map(row => [row.id, row]))
  const supplier = recipient.userType === 'supplier' ? await db.supplierProfiles.findUnique({where:{userId:recipient.id},select:{id:true}}) : null
  const shipments = supplier ? await db.subOrders.findMany({
    where: { orderId: { in: complaints.flatMap(row => row.orderId ? [row.orderId] : []) }, supplierId: supplier.id },
    select: { id: true, orderId: true },
  }) : []
  const shipmentById = new Map(shipments.map(row => [row.id, row]))
  for (const row of legacy) {
    const id = row.relatedEntityId
    if (!id || ambiguous.has(id)) continue
    const complaint = byId.get(id)
    if (!complaint?.orderId) continue
    if (recipient.userType === 'admin' || complaint.buyerId === recipient.id) {
      if (row.relatedShipmentId === null) targets.set(row.id, { kind: 'complaint', id, evidence: 'legacy_exact_reference' })
    } else if (recipient.userType === 'supplier') {
      const exact = row.relatedShipmentId ? shipmentById.get(row.relatedShipmentId) : null
      if (row.relatedShipmentId && exact && complaint.subOrderId === exact.id && exact.orderId === complaint.orderId)
        targets.set(row.id, { kind: 'shipment', orderId: exact.orderId, shipmentId: exact.id, evidence: 'legacy_exact_reference' })
      else
        targets.set(row.id, { kind: 'notice_only', evidence: 'legacy_exact_reference' })
    }
  }
  return targets
}
