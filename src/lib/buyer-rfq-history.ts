import { Prisma } from '@prisma/client'

type Filters = { buyerId: string; search: string; status: string }
type Paging = { page: number; limit: number; cursor: string | null }

export function positivePageParam(raw: string | null, fallback: number, max: number) {
  if (!raw || !/^\d+$/.test(raw)) return fallback
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback
}

function encodeCursor(id: string, { search, status }: Filters) {
  // A position, not a credential. The row is resolved again within the
  // caller's current buyer/query/status selection before it can be used.
  return Buffer.from(JSON.stringify([1, id, search, status])).toString('base64url')
}
function cursorId(token: string, { search, status }: Filters) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(token)) return null
    const value: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
    return Array.isArray(value) && value.length === 4 && value[0] === 1 &&
      typeof value[1] === 'string' && value[1] && value[2] === search && value[3] === status ? value[1] as string : null
  } catch { return null }
}

/** Identify real matching rows before pagination. Compare keyset positions
 * by the same (createdAt,id) ordering as legacy numbered pages; newer RFQs
 * inserted between Load More requests never repeat or displace older rows. */
export async function buyerRfqHistoryPage(tx: Prisma.TransactionClient, filters: Filters, paging: Paging) {
  const { buyerId, status, search } = filters, { page, limit, cursor } = paging
  const anchor = cursor ? cursorId(cursor, filters) : null
  if (cursor && !anchor) return null
  const skip = cursor ? 0 : (page - 1) * limit
  const rows = await tx.$queryRaw<Array<{ total: bigint; anchorCount: bigint; beforeAnchor: bigint; ids: string }>>(Prisma.sql`
    WITH eligible AS (
      SELECT id,createdAt FROM rfqRequests WHERE buyerId=${buyerId}
      ${status ? Prisma.sql`AND status=${status}` : Prisma.empty}
      ${search ? Prisma.sql`AND (id=${search} OR convertedOrderId=${search} OR lower(convertedOrderNumber)=lower(${search})
        OR instr(lower(title),lower(${search}))>0)` : Prisma.empty}
    ), anchor AS (SELECT id,createdAt FROM eligible WHERE id=${anchor ?? ''}),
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
