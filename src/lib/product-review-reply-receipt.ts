import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'

const ACTION = 'product_review_reply_recorded'
export class ReplyReceiptConflict extends Error {
  constructor(message: string, readonly existingReplyId: string | null = null) { super(message) }
}
type Intent = { productId: string; replyToId: string; comment: string | null; images: string | null }
export function replyIntentHash(intent: Intent) {
  return createHash('sha256').update(JSON.stringify(intent)).digest('hex')
}

/** Optional explicit retry key for a real existing product reply. A
 * deliberate new/unkeyed reply is not deduplicated by its text. */
export async function recordedProductReplyId(tx: Prisma.TransactionClient, actorId: string, key: string, hash: string) {
  const logs = await tx.$queryRaw<Array<{ metadata: string | null }>>(Prisma.sql`
    SELECT metadata FROM auditLogs WHERE actorId=${actorId} AND action=${ACTION} AND entityType='reviews'
      AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.requestKey')=${key}
  `)
  if (!logs.length) return null
  if (logs.length !== 1) throw new ReplyReceiptConflict('Earlier reply receipt evidence is ambiguous. Reload the review thread.')
  let saved: { requestKey?: string; requestHash?: string; replyId?: string; version?: number }
  try { saved = JSON.parse(logs[0].metadata || '') } catch { throw new ReplyReceiptConflict('Earlier reply receipt evidence is unavailable. Reload the review thread.') }
  if (saved?.version !== 1 || saved?.requestKey !== key || typeof saved?.replyId !== 'string' || !saved.replyId)
    throw new ReplyReceiptConflict('Earlier reply receipt evidence is unavailable. Reload the review thread.')
  if (saved.requestHash !== hash)
    throw new ReplyReceiptConflict('This reply key already records a different reply intent. Use a new key for a deliberately different response.', saved.replyId)
  return saved.replyId
}

export async function recordProductReplyReceipt(tx: Prisma.TransactionClient, actorId: string, key: string, hash: string, intent: Intent, replyId: string) {
  await tx.auditLogs.create({ data: { actorId, action: ACTION, entityType: 'reviews', entityId: replyId,
    metadata: JSON.stringify({ version: 1, requestKey: key, requestHash: hash, replyId,
      productId: intent.productId, replyToId: intent.replyToId }) } })
}
