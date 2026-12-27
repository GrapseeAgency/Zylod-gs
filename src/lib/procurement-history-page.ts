import { Prisma } from '@prisma/client'

type Filters = { search: string; status: string; kind: 'buyer' | 'supplier' | 'buyer_query' | 'supplier_query' | 'buyer_return' | 'supplier_return' | 'admin_return' | 'supplier_order' | 'buyer_order' | 'buyer_support' | 'seller_support' | 'buyer_support_message' | 'seller_support_message' | 'buyer_sample' | 'supplier_sample' | 'buyer_inspection' | 'admin_inspection' | 'buyer_complaint' | 'admin_complaint' }
export type HistoryPaging = { page: number; limit: number; cursor: string | null }

export function positivePageParam(raw: string | null, fallback: number, max: number) {
  if (!raw || !/^\d+$/.test(raw)) return fallback
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback
}

function cursorVersion(kind: Filters['kind']) {
  return kind === 'buyer' ? 1 : kind === 'supplier' ? 'supplier_quote_v1' : kind === 'buyer_query' ? 'buyer_query_v1' : kind === 'supplier_query' ? 'supplier_query_v1' : kind === 'buyer_return' ? 'buyer_return_v1' : kind === 'supplier_return' ? 'supplier_return_v1' : kind === 'admin_return' ? 'admin_return_v1' : kind === 'supplier_order' ? 'supplier_order_v1' : kind === 'buyer_support' ? 'buyer_support_v1' : kind === 'seller_support' ? 'seller_support_v1' : kind === 'buyer_support_message' ? 'buyer_support_message_v1' : kind === 'seller_support_message' ? 'seller_support_message_v1' : kind === 'buyer_sample' ? 'buyer_sample_v1' : kind === 'supplier_sample' ? 'supplier_sample_v1' : kind === 'buyer_inspection' ? 'buyer_inspection_v1' : kind === 'admin_inspection' ? 'admin_inspection_v1' : kind === 'buyer_complaint' ? 'buyer_complaint_v1' : kind === 'admin_complaint' ? 'admin_complaint_v1' : 'buyer_order_v1'
}

function encodeCursor(id: string, { search, status, kind }: Filters) {
  // A position, not a credential. The row is resolved again within the
  // caller's current query/status selection before it can be used.
  return Buffer.from(JSON.stringify([cursorVersion(kind), id, search, status])).toString('base64url')
}
function cursorId(token: string, { search, status, kind }: Filters) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(token)) return null
    const value: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
    return Array.isArray(value) && value.length === 4 && value[0] === (cursorVersion(kind)) &&
      typeof value[1] === 'string' && value[1] && value[2] === search && value[3] === status ? value[1] as string : null
  } catch { return null }
}

/** Identify real matching rows before pagination. Compare keyset positions
 * by the same (createdAt,id) ordering as numbered pages; newer submissions
 * inserted between Load More requests never repeat or displace older rows. */
export async function procurementHistoryPage(tx: Prisma.TransactionClient, eligible: Prisma.Sql, filters: Filters, paging: HistoryPaging) {
  const { page, limit, cursor } = paging
  const anchor = cursor ? cursorId(cursor, filters) : null
  if (cursor && !anchor) return null
  const skip = cursor ? 0 : (page - 1) * limit
  const rows = await tx.$queryRaw<Array<{ total: bigint; anchorCount: bigint; beforeAnchor: bigint; ids: string }>>(Prisma.sql`
    WITH eligible AS (${eligible}), anchor AS (SELECT id,createdAt FROM eligible WHERE id=${anchor ?? ''}),
    selection AS (
      SELECT id FROM eligible
      ${anchor ? Prisma.sql`WHERE (createdAt,id)<(SELECT createdAt,id FROM anchor)` : Prisma.empty}
      ORDER BY createdAt DESC,id DESC LIMIT ${limit + 1} OFFSET ${skip}
    )
    SELECT (SELECT count(*) FROM eligible) AS total,(SELECT count(*) FROM anchor) AS anchorCount,
      ${anchor ? Prisma.sql`(SELECT count(*) FROM eligible WHERE (createdAt,id)>=(SELECT createdAt,id FROM anchor))` : Prisma.sql`0`} AS beforeAnchor,
      (SELECT json_group_array(id) FROM selection) AS ids`)
  const result = rows[0]
  if (anchor && Number(result.anchorCount) !== 1) return null
  const selected: string[] = JSON.parse(result.ids)
  const ids = selected.slice(0, limit), hasMore = selected.length > limit
  return { ids, total: Number(result.total), page: anchor ? Math.floor(Number(result.beforeAnchor) / limit) + 1 : page,
    hasMore, nextCursor: hasMore ? encodeCursor(ids[ids.length - 1], filters) : null }
}
