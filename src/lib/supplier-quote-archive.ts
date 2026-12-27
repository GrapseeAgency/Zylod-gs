import { Prisma } from '@prisma/client'
import { procurementHistoryPage, type HistoryPaging } from './procurement-history-page'
import { outcomeView } from './rfq-outcomes'
import { rfqSubmissionWindow } from './rfq-submission-window'

export const archiveOutcomes = ['all', 'pending', 'accepted', 'rejected', 'declined', 'not_selected'] as const
export type ArchiveOutcome = typeof archiveOutcomes[number]

/** Quotes are already scoped to one supplier profile; decisions are evidence
 * from that supplier user's own existing inbox, at the exact current revision.
 * "Rejected" alone does not imply why it was rejected. */
export async function supplierQuoteArchive(tx: Prisma.TransactionClient, supplierId: string, userId: string,
  search: string, outcome: ArchiveOutcome, paging: HistoryPaging, now: Date) {
  const reasonOnly = outcome === 'declined' || outcome === 'not_selected'
  const status = reasonOnly ? 'rejected' : outcome
  const proof = reasonOnly ? Prisma.sql`
    JOIN (SELECT relatedQuoteId,relatedEntityId,relatedQuoteRevision FROM notifications
      WHERE userId=${userId} AND relatedQuoteDecision IN ('declined','not_selected')
      GROUP BY relatedQuoteId,relatedEntityId,relatedQuoteRevision
      HAVING count(DISTINCT relatedQuoteDecision)=1 AND min(relatedQuoteDecision)=${outcome}) n
    ON n.relatedQuoteId=q.id AND n.relatedEntityId=q.rfqId AND n.relatedQuoteRevision=q.revision` : Prisma.empty
  const window = await procurementHistoryPage(tx, Prisma.sql`
    SELECT q.id,q.createdAt FROM rfqQuotes q JOIN rfqRequests r ON r.id=q.rfqId ${proof}
    WHERE q.supplierId=${supplierId} ${status === 'all' ? Prisma.empty : Prisma.sql`AND q.status=${status}`}
    ${search ? Prisma.sql`AND (q.id=${search} OR r.id=${search} OR instr(lower(r.title),lower(${search}))>0)` : Prisma.empty}
  `, { kind: 'supplier', search, status: outcome }, paging)
  if (!window) return null
  const quotes = await tx.rfqQuotes.findMany({ where: { id: { in: window.ids }, supplierId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, rfqId: true, revision: true,
      status: true, offerMode: true, pricePerUnit: true, totalPrice: true, deliveryDays: true, createdAt: true,
      rfqRequest: { select: { title: true, status: true, deadline: true } },
      revisionRequests: { where: { status: 'pending' }, select: { quoteRevision: true } } } })
  const notices = await tx.notifications.findMany({ where: { userId, relatedQuoteId: { in: window.ids } },
    select: { relatedEntityId: true, relatedQuoteId: true, relatedQuoteRevision: true, relatedQuoteDecision: true } })
  const owned = new Map(quotes.map(q => [q.id, q])), reasons = new Map<string, Set<string>>()
  for (const notice of notices) {
    const result = outcomeView(notice), q = result && owned.get(result.quoteId)
    if (!q || !result?.reason || q.rfqId !== result.rfqId || q.revision !== result.revision || q.status !== result.status) continue
    const found = reasons.get(q.id) ?? new Set<string>()
    found.add(result.reason); reasons.set(q.id, found)
  }
  return { data: quotes.map(q => {
    const reason = reasons.get(q.id)
    return { quoteId: q.id, rfqId: q.rfqId, requestTitle: q.rfqRequest.title, requestStatus: q.rfqRequest.status,
      submissionWindow: rfqSubmissionWindow(q.rfqRequest.status, q.rfqRequest.deadline, now),
      revision: q.revision, quoteStatus: q.status, decisionReason: reason?.size === 1 ? [...reason][0] : null,
      revisionRequested: q.status === 'pending' && q.revisionRequests.some(r => r.quoteRevision === q.revision),
      offerMode: q.offerMode, pricePerUnit: q.pricePerUnit, totalPrice: q.totalPrice, deliveryDays: q.deliveryDays,
      firstSubmittedAt: q.createdAt }
  }), pagination: { page: window.page, limit: paging.limit, total: window.total, totalPages: Math.ceil(window.total / paging.limit),
    hasMore: window.hasMore, nextCursor: window.nextCursor } }
}
