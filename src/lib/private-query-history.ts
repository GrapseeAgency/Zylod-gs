import type { Prisma, sellerCustomerQueries } from '@prisma/client'
import { parseRequestedSku, type RfqSku } from './rfq-offer'

type FiledSelection='listing'|'listing_with_options'|'variant'
type FiledContext = { version: 1; product: RfqSku | null; supplierName: string | null; selection:FiledSelection|null }

export function parseFiledQueryContext(raw: string | null): FiledContext | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    if (!v || v.version !== 1 || !(v.supplierName === null || typeof v.supplierName === 'string')) return null
    const product = v.product === null ? null : parseRequestedSku(JSON.stringify(v.product))
    if (v.product !== null && !product) return null
    // Older snapshots have no evidence of whether further options existed.
    const selection=product && (product.variantId?v.selection==='variant':v.selection==='listing'||v.selection==='listing_with_options')?v.selection as FiledSelection:null
    return { version: 1, product, supplierName: v.supplierName, selection }
  } catch { return null }
}

export const replyWindow = 20
export const replyHistoryInclude = {
  orderBy: { sequence: 'desc' as const }, take: replyWindow,
  select: { sequence: true, replyMessage: true, sentAt: true, source: true },
}
type Reply = { sequence: number | null; replyMessage: string; sentAt: Date | null; source: string }
type ReplyRow = {
  requestSnapshot: string | null; replyMessage: string | null; repliedAt: Date | null;
  replies: Reply[]; _count: { replies: number };
}
export function queryReplyHistory(row: ReplyRow, page = 1) {
  const legacy = row._count.replies === 0 && !!row.replyMessage
  const replies = legacy ? (page === 1 ? [{ sequence: null, replyMessage: row.replyMessage!, sentAt: row.repliedAt, source: 'legacy_saved_reply' }] : []) : row.replies
  const count = row._count.replies || (legacy ? 1 : 0)
  return {
    replyHistory: replies, replyHistoryCount: count,
    replyHistoryPage: page, replyHistoryHasMore: count > (page - 1) * replyWindow + replies.length,
    replyHistoryCoverage: parseFiledQueryContext(row.requestSnapshot) ? 'recorded_since_filing' : 'legacy_prior_history_unknown',
  }
}

/** Ensure an old saved reply is preserved before writing a new revision.
 * No fabricated timestamp, ordinal or prior missing reply is reconstructed. */
export async function appendQueryReply(tx: Prisma.TransactionClient, row: {
  id: string; replyMessage: string | null; repliedAt: Date | null;
}, replyMessage: string, sentAt: Date) {
  let sequence = (await tx.sellerQueryReplies.findFirst({ where: { queryId: row.id }, orderBy: { sequence: 'desc' },
    select: { sequence: true } }))?.sequence ?? 0
  if (sequence === 0 && row.replyMessage) {
    await tx.sellerQueryReplies.create({ data: { queryId: row.id, sequence: ++sequence,
      replyMessage: row.replyMessage, sentAt: row.repliedAt, source: 'legacy_saved_reply' } })
  }
  await tx.sellerQueryReplies.create({ data: { queryId: row.id, sequence: sequence + 1, replyMessage, sentAt, source: 'recorded' } })
  return sequence + 1
}

export function publicPrivateQuery(row: sellerCustomerQueries) {
  const filed = parseFiledQueryContext(row.requestSnapshot)
  return { id: row.id, buyerId: row.buyerId, supplierId: row.supplierId, productId: row.productId,
    queryType: row.queryType, subject: row.subject, message: row.message, status: row.status, replyMessage: row.replyMessage,
    repliedAt: row.repliedAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
    filedProduct: filed?.product ?? null, filedSelection:filed?.selection??null, productEvidence: filed ? filed.product ? 'filing_snapshot' : 'store_only' : row.productId ? 'legacy_live_unverified' : 'legacy_unknown' }
}
