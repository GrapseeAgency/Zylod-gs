import { Prisma } from '@prisma/client'
import { positivePageParam } from './procurement-history-page'
import { REVIEW_MEDIA_WHITESPACE } from './review-media-references'

type Filter = { productId: string; sort: 'newest' | 'highest' | 'lowest'; rating: number | null; verified: boolean; media: boolean }
function filterValue(f: Filter) { return [f.productId, f.sort, f.rating, f.verified, f.media] }
function cursorFor(id: string, f: Filter) {
  return Buffer.from(JSON.stringify(['product_review_v1', id, filterValue(f)])).toString('base64url')
}
function cursorId(token: string, f: Filter) {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(token)) return null
    const value: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
    return Array.isArray(value) && value.length === 3 && value[0] === 'product_review_v1' &&
      typeof value[1] === 'string' && value[1] && JSON.stringify(value[2]) === JSON.stringify(filterValue(f))
      ? value[1] as string : null
  } catch { return null }
}

/** Exact existing public root-review selection before page hydration. The
 * immutable historical verified marker and stored media reference array are
 * the evidence here; no historical badges or media files are reconstructed. */
export async function productReviewArchivePage(tx: Prisma.TransactionClient, productId: string, query: URLSearchParams) {
  const requestedSort = query.get('sortBy')
  const sort = requestedSort === 'highest' || requestedSort === 'lowest' ? requestedSort : 'newest'
  const rawRating = parseInt(query.get('rating') || '', 10)
  const rating = rawRating >= 1 && rawRating <= 5 ? rawRating : null
  const verified = query.get('verified') === 'true', media = query.get('withMedia') === 'true'
  const filters: Filter = { productId, sort, rating, verified, media }
  const page = positivePageParam(query.get('page'), 1, 20_000_000)
  const limit = positivePageParam(query.get('limit'), 10, 100)
  const cursor = query.get('cursor'), anchor = cursor ? cursorId(cursor, filters) : null
  if (cursor && !anchor) return null
  const skip = anchor ? 0 : (page - 1) * limit

  // json_type/json_each must never receive a malformed legacy JSON value.
  const safeJson = Prisma.sql`CASE WHEN json_valid(r.images) THEN r.images ELSE '[]' END`
  const mediaArray = Prisma.sql`CASE WHEN json_type(${safeJson})='array' THEN ${safeJson} ELSE '[]' END`
  const order = sort === 'highest' ? Prisma.sql`rating DESC,createdAt DESC,id DESC`
    : sort === 'lowest' ? Prisma.sql`rating ASC,createdAt DESC,id DESC` : Prisma.sql`createdAt DESC,id DESC`
  const timeAfter = Prisma.sql`(createdAt,id)<(SELECT createdAt,id FROM anchor)`
  const after = sort === 'highest' ? Prisma.sql`(rating<(SELECT rating FROM anchor) OR (rating=(SELECT rating FROM anchor) AND ${timeAfter}))`
    : sort === 'lowest' ? Prisma.sql`(rating>(SELECT rating FROM anchor) OR (rating=(SELECT rating FROM anchor) AND ${timeAfter}))` : timeAfter

  const rows = await tx.$queryRaw<Array<{ total: bigint; anchorCount: bigint; beforeAnchor: bigint; ids: string }>>(Prisma.sql`
    WITH eligible AS (
      SELECT r.id,r.rating,r.createdAt FROM reviews r WHERE r.productId=${productId} AND r.replyToId IS NULL
      ${rating !== null ? Prisma.sql`AND r.rating=${rating}` : Prisma.empty}
      ${verified ? Prisma.sql`AND r.verifiedPurchase=1` : Prisma.empty}
      ${media ? Prisma.sql`AND EXISTS (SELECT 1 FROM json_each(${mediaArray}) m
        WHERE m.type='text' AND length(trim(m.value,${REVIEW_MEDIA_WHITESPACE}))>0)` : Prisma.empty}
    ), anchor AS (SELECT id,rating,createdAt FROM eligible WHERE id=${anchor ?? ''}),
    selection AS (
      SELECT id FROM eligible ${anchor ? Prisma.sql`WHERE ${after}` : Prisma.empty}
      ORDER BY ${order} LIMIT ${limit + 1} OFFSET ${skip}
    )
    SELECT (SELECT count(*) FROM eligible) AS total,(SELECT count(*) FROM anchor) AS anchorCount,
      ${anchor ? Prisma.sql`(SELECT count(*) FROM eligible WHERE NOT (${after}))` : Prisma.sql`0`} AS beforeAnchor,
      (SELECT json_group_array(id) FROM selection) AS ids`)
  const result = rows[0]
  if (anchor && Number(result.anchorCount) !== 1) return null
  const selected: string[] = JSON.parse(result.ids), ids = selected.slice(0,limit)
  const total = Number(result.total), hasMore = selected.length > limit
  return { ids, pagination: { page: anchor ? Math.floor(Number(result.beforeAnchor) / limit) + 1 : page,
    limit, total, totalPages: Math.ceil(total / limit), hasMore, nextCursor: hasMore ? cursorFor(ids[ids.length - 1],filters) : null } }
}
