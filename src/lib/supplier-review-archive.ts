import { Prisma } from '@prisma/client'
import { positivePageParam } from './procurement-history-page'

type ReviewKind = 'product' | 'store'
type Scope = { supplierId: string; kind: ReviewKind | 'all'; productId: string; reviewId: string }
type ReviewPosition = { id: string; kind: ReviewKind }
const keyOf = (scope: Scope) => [scope.supplierId,scope.kind,scope.productId,scope.reviewId]
function encode(position: ReviewPosition, scope: Scope) {
  return Buffer.from(JSON.stringify(['supplier_review_v1',position.id,position.kind,keyOf(scope)])).toString('base64url')
}
function decode(token: string, scope: Scope): ReviewPosition | null {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(token)) return null
    const value: unknown = JSON.parse(Buffer.from(token,'base64url').toString('utf8'))
    if (!Array.isArray(value) || value.length !== 4 || value[0] !== 'supplier_review_v1' ||
      typeof value[1] !== 'string' || !value[1] || (value[2] !== 'product' && value[2] !== 'store') ||
      JSON.stringify(value[3]) !== JSON.stringify(keyOf(scope))) return null
    return { id: value[1],kind:value[2] }
  } catch { return null }
}

/** One stable page of this seller's actual public product roots and
 * separate store ratings. A position includes kind as well as the real id,
 * so both rails stay distinct even when their timestamps tie. */
export async function supplierReviewArchivePage(tx: Prisma.TransactionClient, supplierId: string, query: URLSearchParams) {
  const rawKind = query.get('kind'), kind = rawKind === 'product' || rawKind === 'store' ? rawKind : 'all'
  const productId = query.get('productId') || '', reviewId = query.get('reviewId') || ''
  const scope: Scope = { supplierId,kind,productId,reviewId }
  const page = positivePageParam(query.get('page'),1,20_000_000), limit = positivePageParam(query.get('limit'),50,100)
  const token = query.get('cursor'), anchor = token ? decode(token,scope) : null
  if (token && !anchor) return null
  const skip = anchor ? 0 : (page-1)*limit
  const after = Prisma.sql`(createdAt,id,kind)<(SELECT createdAt,id,kind FROM anchor)`
  const results = await tx.$queryRaw<Array<{ total:bigint; anchorCount:bigint; beforeAnchor:bigint; positions:string }>>(Prisma.sql`
    WITH eligible AS (
      SELECT r.id,'product' AS kind,r.createdAt FROM reviews r JOIN products p ON p.id=r.productId
      WHERE p.supplierId=${supplierId} AND r.replyToId IS NULL
      ${kind === 'store' ? Prisma.sql`AND 0=1` : Prisma.empty}
      ${productId ? Prisma.sql`AND r.productId=${productId}` : Prisma.empty}
      ${reviewId ? Prisma.sql`AND r.id=${reviewId}` : Prisma.empty}
      UNION ALL
      SELECT r.id,'store' AS kind,r.createdAt FROM supplierReviews r WHERE r.supplierId=${supplierId}
      ${kind === 'product' || productId ? Prisma.sql`AND 0=1` : Prisma.empty}
      ${reviewId ? Prisma.sql`AND r.id=${reviewId}` : Prisma.empty}
    ), anchor AS (SELECT id,kind,createdAt FROM eligible WHERE id=${anchor?.id??''} AND kind=${anchor?.kind??''}),
    selection AS (
      SELECT id,kind FROM eligible ${anchor ? Prisma.sql`WHERE ${after}` : Prisma.empty}
      ORDER BY createdAt DESC,id DESC,kind DESC LIMIT ${limit+1} OFFSET ${skip}
    )
    SELECT (SELECT count(*) FROM eligible) AS total,(SELECT count(*) FROM anchor) AS anchorCount,
      ${anchor ? Prisma.sql`(SELECT count(*) FROM eligible WHERE NOT (${after}))` : Prisma.sql`0`} AS beforeAnchor,
      (SELECT json_group_array(json_object('id',id,'kind',kind)) FROM selection) AS positions`)
  const result = results[0]
  if (anchor && Number(result.anchorCount)!==1) return null
  const selected: ReviewPosition[] = JSON.parse(result.positions)
  const positions = selected.slice(0,limit), total=Number(result.total),hasMore=selected.length>limit
  return { positions, pagination:{page:anchor?Math.floor(Number(result.beforeAnchor)/limit)+1:page,
    limit,total,totalPages:Math.ceil(total/limit),hasMore,nextCursor:hasMore?encode(positions[positions.length-1],scope):null} }
}
