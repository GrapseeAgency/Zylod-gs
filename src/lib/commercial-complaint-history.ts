import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { positivePageParam, procurementHistoryPage } from '@/lib/procurement-history-page'

export const complaintArchiveReferences = {
  complaintId: z.string().trim().min(1).max(255).optional(),
  orderId: z.string().trim().min(1).max(255).optional(),
  subOrderId: z.string().trim().min(1).max(255).optional(),
}
export function complaintArchiveReferenceInput(query: URLSearchParams) {
  return {
    complaintId: query.get('complaintId') ?? undefined,
    orderId: query.get('orderId') ?? undefined,
    subOrderId: query.get('subOrderId') ?? undefined,
  }
}
type Filters = { status: string; take: number; complaintId?: string; orderId?: string; subOrderId?: string }

/** Apply actual references/status before the page window. The existing buyer
 * scope and admin registry remain unchanged, and old rows retain all facts. */
export async function commercialComplaintHistory(tx: Prisma.TransactionClient, buyerId: string | null, filters: Filters, query: URLSearchParams) {
  const { status, take, complaintId, orderId, subOrderId } = filters
  const page = positivePageParam(query.get('page'), 1, 20_000_000)
  const window = await procurementHistoryPage(tx, Prisma.sql`
    SELECT id,createdAt FROM complaints WHERE 1=1
      ${buyerId !== null ? Prisma.sql`AND buyerId=${buyerId}` : Prisma.empty}
      ${status !== 'all' ? Prisma.sql`AND status=${status}` : Prisma.empty}
      ${complaintId ? Prisma.sql`AND id=${complaintId}` : Prisma.empty}
      ${orderId ? Prisma.sql`AND orderId=${orderId}` : Prisma.empty}
      ${subOrderId ? Prisma.sql`AND subOrderId=${subOrderId}` : Prisma.empty}
  `, { kind: buyerId === null ? 'admin_complaint' : 'buyer_complaint', status, search: JSON.stringify([complaintId ?? '', orderId ?? '', subOrderId ?? '']) },
  { page, limit: take, cursor: query.get('cursor') })
  if (!window) return null
  const rows = await tx.complaints.findMany({ where: { id: { in: window.ids }, ...(buyerId === null ? {} : { buyerId }) } })
  const byId = new Map(rows.map(row => [row.id, row]))
  return {
    complaints: window.ids.flatMap(id => { const row = byId.get(id); return row ? [row] : [] }),
    pagination: { page: window.page, limit: take, total: window.total, totalPages: Math.ceil(window.total / take),
      hasMore: window.hasMore, nextCursor: window.nextCursor },
  }
}
