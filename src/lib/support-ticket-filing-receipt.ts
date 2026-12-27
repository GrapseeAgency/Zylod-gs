import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'

type Rail = 'buyer' | 'seller'
type Ticket = { id: string; category: string; priority: string; status: string; createdAt: Date; relatedOrderId?: string | null; relatedShipmentId?: string | null; relatedOrderNumber?: string | null }
export type SupportFilingReceipt = { id: string; category: string; priority: string; status: string; createdAt: string; relatedOrderId?: string | null; relatedShipmentId?: string | null; relatedOrderNumber?: string | null }
const scopeFor = (rail: Rail) => rail === 'buyer'
  ? { action: 'buyer_support_ticket_created', entityType: 'supportTickets' }
  : { action: 'seller_support_ticket_created', entityType: 'sellerSupportTickets' }

export const validSupportRequestKey = (key: string) => /^[A-Za-z0-9_-]{16,100}$/.test(key)
export function supportRequestHash(intent: Record<string, unknown>) {
  return createHash('sha256').update(JSON.stringify(intent)).digest('hex')
}

export class SupportFilingConflict extends Error {
  constructor(message: string, readonly existingTicketId: string | null = null) { super(message) }
}

/** Resolve only a real keyed filing receipt in this actor's existing rail.
 * The full current ticket row is read separately (its later review status
 * is not fixed at filing time). Earlier unkeyed content is never guessed. */
export async function existingSupportFiling(tx: Prisma.TransactionClient, rail: Rail, actorId: string, key: string, hash: string) {
  const scope = scopeFor(rail)
  const rows = await tx.$queryRaw<Array<{ entityId:string|null; metadata:string|null }>>(Prisma.sql`
    SELECT entityId,metadata FROM auditLogs WHERE actorId=${actorId} AND action=${scope.action} AND entityType=${scope.entityType}
      AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.supportRequestKey')=${key}
  `)
  if (!rows.length) return null
  if (rows.length !== 1) throw new SupportFilingConflict('Earlier ticket receipt evidence is ambiguous. Review your actual ticket history.')
  let saved: { filingReceiptVersion?:number; supportRequestKey?:string; supportRequestHash?:string; filingReceipt?:SupportFilingReceipt }
  try { saved=JSON.parse(rows[0].metadata || '') } catch { throw new SupportFilingConflict('Earlier ticket receipt evidence is unavailable. Review your actual ticket history.') }
  const receipt = saved?.filingReceipt
  if (saved?.filingReceiptVersion !== 1 || saved?.supportRequestKey !== key || !receipt ||
      receipt.id !== rows[0].entityId || typeof receipt.id !== 'string' || !receipt.id ||
      typeof receipt.category !== 'string' || typeof receipt.priority !== 'string' ||
      receipt.status !== 'open' || typeof receipt.createdAt !== 'string')
    throw new SupportFilingConflict('Earlier ticket receipt evidence is unavailable. Review your actual ticket history.')
  if (rail==='seller'&&receipt.relatedShipmentId!==undefined&&
      (typeof receipt.relatedShipmentId!=='string'||!receipt.relatedShipmentId||
       typeof receipt.relatedOrderId!=='string'||!receipt.relatedOrderId||typeof receipt.relatedOrderNumber!=='string'))
    throw new SupportFilingConflict('Earlier ticket shipment evidence is unavailable. Review your actual ticket history.')
  if (saved.supportRequestHash !== hash)
    throw new SupportFilingConflict('This ticket key already records a different request. Use a new key for a deliberately new ticket.', receipt.id)
  return receipt
}

/** The existing seller filing audit still exists for every new seller
 * ticket. A keyed buyer filing also records a durable receipt. Do not
 * duplicate the private subject/description into audit metadata. */
export async function recordSupportFiling(tx: Prisma.TransactionClient, rail: Rail, actorId: string, ticket: Ticket,
  key: string | null, hash: string | null, previousMetadata: Record<string, unknown> = {}) {
  const receipt: SupportFilingReceipt = { id: ticket.id, category: ticket.category, priority: ticket.priority,
    status: ticket.status, createdAt: ticket.createdAt.toISOString(),
    ...(rail === 'buyer' ? { relatedOrderId: ticket.relatedOrderId ?? null }
      : ticket.relatedShipmentId ? {relatedShipmentId:ticket.relatedShipmentId,relatedOrderId:ticket.relatedOrderId,relatedOrderNumber:ticket.relatedOrderNumber} : {}) }
  const scope = scopeFor(rail)
  await tx.auditLogs.create({ data: { actorId, ...scope, entityId: ticket.id, metadata: JSON.stringify({
    ...previousMetadata,
    ...(key && hash ? { filingReceiptVersion: 1, supportRequestKey:key, supportRequestHash:hash, filingReceipt:receipt } : {}),
  }) } })
  return receipt
}
