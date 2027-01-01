import {dhakaViewWindow} from '@/lib/dhaka-view-window'
import {privateHistoryPosition,historyPosition} from '@/lib/private-search-history'
import { catalogCardTerms } from '@/lib/search-listing-terms'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * THE RECENTLY-VIEWED RAIL (Task 104) — backed by the REAL `browsingHistory`
 * table. The previous implementation queried `(db as any).recentlyViewed` — a
 * model the schema has NEVER had — so every call was a guaranteed 500 hidden
 * from tsc by the `as any` cast, while `browsingHistory` sat with zero writers
 * and zero readers. This route is the whole circuit:
 *
 * - POST   record a view (upsert on buyerId+productId — a re-visit bumps
 *          viewedAt; hidden/pending products are refused with the same 404 as
 *          phantoms, the no-leak doctrine). History is capped at the newest
 *          HISTORY_CAP rows per user — the oldest are pruned, never silently
 *          accumulated forever.
 * - GET    newest-first cursor pagination for the owner only.
 * - DELETE ?productId=<id> removes one row; no param clears ALL of the
 *          caller's rows (deleteMany is always scoped by the session user —
 *          a foreign productId is an honest no-op, not an error).
 *
 * Guests are 401 by design: the model requires a buyerId, and a client-side
 * only history would be a second source of truth. The PDP fires POST
 * fire-and-forget; unauthenticated visits simply leave no server history.
 */

const HISTORY_CAP = 100

function shapeRow(row: {
  id: string
  viewedAt: Date
  product: {
    id: string
    name: string
    slug: string
    basePrice: number
    currency: string
    unit: string
    moq: number
    stockQuantity: number
    ratingAvg: number
    reviewCount: number
    thumbnailUrl: string | null
    isActive: boolean
    maxOrderQty: number | null
    bundleSize: number | null
    weightKg: number | null
    supplier: { id: string; companyName: string; verificationStatus: string }
    variants: { stockQuantity:number; priceOverride:number|null }[]
    priceTiers: { minQty: number; maxQty: number | null; pricePerUnit: number }[]
  }
}) {
  return {
    id: row.id,
    viewedAt: row.viewedAt.toISOString(),
    product: {
      id: row.product.id,
      name: row.product.name,
      slug: row.product.slug,
      basePrice: row.product.basePrice,
      currency: row.product.currency,
      unit: row.product.unit,
      moq: row.product.moq,
      stockQuantity: row.product.stockQuantity,
      ratingAvg: row.product.ratingAvg,
      reviewCount: row.product.reviewCount,
      thumbnailUrl: row.product.thumbnailUrl,
      isActive: row.product.isActive,
      maxOrderQty: row.product.maxOrderQty,
      bundleSize: row.product.bundleSize,
      weightKg: row.product.weightKg,
      supplier: {
        id: row.product.supplier?.id || '',
        companyName: row.product.supplier?.companyName || 'Supplier',
        // same vocabulary the PDP + storefront render: 'approved' == verified
        isVerified: row.product.supplier?.verificationStatus === 'approved',
      },
      requiresVariant: row.product.variants.length>0,
      purchaseTerms: catalogCardTerms(row.product),
      priceTiers: row.product.priceTiers.map((t) => ({
        minQty: t.minQty,
        maxQty: t.maxQty,
        pricePerUnit: t.pricePerUnit,
      })),
    },
  }
}

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'recently-viewed-list', 120, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = new URL(request.url)
    const limit = Number(searchParams.get('limit') ?? 20)
    if(!Number.isSafeInteger(limit)||limit<1||limit>50||[...searchParams.keys()].some(k=>!['limit','cursor','itemId','after','period','anchorDay'].includes(k)||searchParams.getAll(k).length!==1))return NextResponse.json({code:'INVALID_HISTORY_QUERY'},{status:400})
    const cursor = searchParams.get('cursor')

    const item=searchParams.get('itemId'),after=searchParams.get('after'),owner=auth.user.id
    if((cursor!==null&&(!cursor||cursor.length>190))||(after!==null&&cursor)||(item!==null&&(!item||item.length>190||after||cursor)))return NextResponse.json({code:'INVALID_HISTORY_QUERY'},{status:400})
    let window;try{window=dhakaViewWindow(searchParams.get('period')??'all',searchParams.get('anchorDay'))}catch{return NextResponse.json({code:'INVALID_DHAKA_WINDOW'},{status:400})}
    if(window.period!=='all'&&(item||cursor))return NextResponse.json({code:'EXACT_VIEW_WINDOW_REQUIRED'},{status:400})
    const scope=window.period==='all'?'viewed':'viewed:'+window.period+':'+window.anchorDay
    let pos;try{pos=privateHistoryPosition(after,owner,scope)}catch{return NextResponse.json({code:'INVALID_HISTORY_POSITION'},{status:400})}
    const base={buyerId:owner,product:{isActive:true,isApproved:true},...(window.fromInclusive&&window.toExclusive?{viewedAt:{gte:window.fromInclusive,lt:window.toExclusive}}:{})}
    const [totalMatching,rows] = await db.$transaction([db.browsingHistory.count({where:base}),db.browsingHistory.findMany({
      where: { ...base,...(item?{id:item}:{}),...(pos?{OR:[{viewedAt:{lt:pos.date}},{viewedAt:pos.date,id:{lt:pos.id}}]}:{}) },
      include: {
        product: {
          select: {
            id: true,
            wishlists:{where:{buyerId:owner},select:{id:true},take:1},
            name: true,
            slug: true,
            basePrice: true,
            currency: true,
            unit: true,
            moq: true,
            stockQuantity: true,
            ratingAvg: true,
            reviewCount: true,
            thumbnailUrl: true,
            isActive: true,
            maxOrderQty: true,
            bundleSize: true,
            weightKg: true,
            supplier: { select: { id: true, companyName: true, verificationStatus: true } },
            variants: {select:{stockQuantity:true,priceOverride:true}},
            priceTiers: { orderBy: { minQty: 'asc' }, select: { minQty: true, maxQty: true, pricePerUnit: true } },
          },
        },
      },
      orderBy: [{ viewedAt: 'desc' },{id:'desc'}],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })])

    if(item&&!rows.length)return NextResponse.json({code:'HISTORY_ITEM_NOT_FOUND'},{status:404,headers:{'Cache-Control':'private, no-store'}})
    const hasMore = rows.length > limit
    if (hasMore) rows.pop()

    return NextResponse.json({
      success: true,
      data: rows.map(r=>({...shapeRow(r),savedMembershipId:r.product.wishlists[0]?.id??null})),
      meta: {
        count: rows.length,totalMatching,window,
        hasMore,
        nextCursor: hasMore ? rows[rows.length - 1].id : null,
        next:hasMore?historyPosition(owner,scope,rows[rows.length-1],rows[rows.length-1].viewedAt):null,ownerId:owner,scope:'private_account_views',retentionLimit:HISTORY_CAP,
      },
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('RecentlyViewed GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'recently-viewed-write', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const body = await request.json().catch(() => null)
    const productId = typeof body?.productId === 'string' ? body.productId.trim() : ''
    if (!productId) {
      return NextResponse.json({ error: 'productId is required' }, { status: 400 })
    }

    // Visible-product doctrine: only an ACTIVE + APPROVED listing is viewable,
    // so only such a listing can enter history. A hidden or pending product is
    // the SAME 404 as a phantom one — never discoverable through this rail.
    const product = await db.products.findUnique({
      where: { id: productId },
      select: { id: true, isActive: true, isApproved: true },
    })
    if (!product || !product.isActive || !product.isApproved) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    const row = await db.browsingHistory.upsert({
      where: { buyerId_productId: { buyerId: auth.user.id, productId } },
      create: { buyerId: auth.user.id, productId },
      update: { viewedAt: new Date() },
    })

    // Cap enforcement: prune everything older than the newest HISTORY_CAP
    // rows (viewedAt desc, id desc as the deterministic tiebreak).
    const keep = await db.browsingHistory.findMany({
      where: { buyerId: auth.user.id },
      orderBy: [{ viewedAt: 'desc' }, { id: 'desc' }],
      take: HISTORY_CAP,
      select: { viewedAt: true, id: true },
    })
    if (keep.length === HISTORY_CAP) {
      const pivot = keep[keep.length - 1]
      const removed = await db.browsingHistory.deleteMany({
        where: {
          buyerId: auth.user.id,
          OR: [
            { viewedAt: { lt: pivot.viewedAt } },
            { viewedAt: pivot.viewedAt, id: { lt: pivot.id } },
          ],
        },
      })
      if (removed.count > 0) {
        console.log(`[recently-viewed] pruned ${removed.count} rows for user ${auth.user.id}`)
      }
    }

    return NextResponse.json(
      {
        success: true,
        data: { productId, viewedAt: row.viewedAt.toISOString() },
        message: 'View recorded',
      },
      { status: 201 },
    )
  } catch (error) {
    console.error('RecentlyViewed POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'recently-viewed-write', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = new URL(request.url)
    const productId = searchParams.get('productId')
    if([...searchParams.keys()].some(k=>k!=='productId')||searchParams.getAll('productId').length>1||productId!==null&&!productId.trim())return NextResponse.json({code:'REVIEW_EXACT_HISTORY_SELECTION'},{status:400})

    // Both branches are scoped by the session user. A productId the caller
    // never viewed (or that belongs to someone else) deletes 0 rows — the
    // honest count comes back in the body.
    const result = productId
      ? await db.browsingHistory.deleteMany({ where: { buyerId: auth.user.id, productId } })
      : await db.browsingHistory.deleteMany({ where: { buyerId: auth.user.id } })

    return NextResponse.json({
      success: true,
      deletedCount: result.count,
      message: result.count === 1 ? 'Removed from history' : 'History cleared',
    })
  } catch (error) {
    console.error('RecentlyViewed DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
