import type { Prisma } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { supplierReviewArchivePage } from '@/lib/supplier-review-archive'

/**
 * GET /api/supplier/reviews — the seller's reviews console. REAL buyer
 * reviews of BOTH kinds the platform persists:
 *   kind 'product' — db.reviews joined via products.supplierId = my profile
 *                    (verifiedPurchase, product name/thumbnail attached);
 *   kind 'store'   — db.supplierReviews where supplierId = my profile (the
 *                    verified-purchase-gated store rail, Task 105 writer).
 * Audit unit 18 found the store rail was a one-sided circuit: buyers could
 * write store reviews but NO seller surface ever read them. Both lists are
 * merged newest-first (default recent 50), with actual per-kind whole-history
 * aggregates, exact root/store reference lookup and stable continuation. A supplier with no reviews gets an honest empty list — never
 * fabricated praise.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-reviews', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const query = request.nextUrl.searchParams
    const productId = query.get('productId') || undefined, reviewId = query.get('reviewId') || undefined
    const rootScope: Prisma.reviewsWhereInput = { product: { supplierId: profile.id }, replyToId: null }
    return await db.$transaction(async tx => {
      const window = await supplierReviewArchivePage(tx, profile.id, query)
      if (!window) return NextResponse.json({ error: 'Review history position changed; start a new page.' }, { status: 400 })
      const productIds = window.positions.filter(p=>p.kind==='product').map(p=>p.id), storeIds = window.positions.filter(p=>p.kind==='store').map(p=>p.id)
      const [reviews, storeReviews, productAggregate, storeAggregate] = await Promise.all([
        tx.reviews.findMany({
          where: { ...rootScope, id: { in: productIds } },
          select: {
            id: true,
            rating: true,
            comment: true,
            verifiedPurchase: true,
            createdAt: true,
            _count: { select: { replies: true } },
            product: { select: { id: true, name: true, thumbnailUrl: true, supplierId: true } },
            buyer: {
              select: {
                id: true,
                buyerProfile: { select: { fullName: true, businessName: true } },
              },
            },
          },
        }),
        tx.supplierReviews.findMany({
          where: { supplierId: profile.id, id: { in: storeIds } },
          select: {
            id: true,
            rating: true,
            comment: true,
            createdAt: true,
            buyer: {
              select: {
                id: true,
                buyerProfile: { select: { fullName: true, businessName: true } },
              },
            },
          },
        }),
        tx.reviews.aggregate({ where: rootScope, _avg: { rating: true }, _count: { id: true } }),
        tx.supplierReviews.aggregate({ where: { supplierId: profile.id }, _avg: { rating: true }, _count: { id: true } }),
      ])

      const productRows = reviews.map((review) => ({
        id: review.id,
        kind: 'product' as const,
        supplierId: review.product.supplierId,
        rating: review.rating,
        comment: review.comment,
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt,
        productName: review.product.name,
        productId: review.product.id,
        replyCount: review._count.replies,
        productThumbnail: review.product.thumbnailUrl,
        buyerName:
          review.buyer.buyerProfile?.businessName ||
          review.buyer.buyerProfile?.fullName ||
          'Anonymous buyer',
      }))

      const storeRows = storeReviews.map((review) => ({
        id: review.id,
        kind: 'store' as const,
        supplierId: profile.id,
        rating: review.rating,
        comment: review.comment,
        // The store rail's writer enforces a real delivered order from this
        // supplier before the row can exist (POST /api/suppliers/[id]/reviews) —
        // so every row here IS a verified purchase by construction.
        verifiedPurchase: true,
        createdAt: review.createdAt,
        productName: null,
        productId: null,
        replyCount: null,
        productThumbnail: null,
        buyerName:
          review.buyer.buyerProfile?.businessName ||
          review.buyer.buyerProfile?.fullName ||
          'Anonymous buyer',
      }))

      // Hydrate exactly the previously selected combined root/store
      // positions, preserving their stable cross-rail order.
      const byKey = new Map([...productRows,...storeRows].map(row => [row.kind+':'+row.id,row]))
      const merged = window.positions.flatMap(position => {
        const row=byKey.get(position.kind+':'+position.id); return row ? [row] : []
      })

      return NextResponse.json({
        success: true,
        pagination: window.pagination,
        data: {
          // Headline aggregates stay the PRODUCT rating (the marketplace-facing
          // number); the store rail carries its own honest pair below.
          averageRating: Math.round((productAggregate._avg.rating ?? 0)*10)/10,
          totalReviews: productAggregate._count.id,
          storeAverageRating: Math.round((storeAggregate._avg.rating ?? 0)*10)/10,
          storeTotalReviews: storeAggregate._count.id,
          listScope: reviewId ? 'exact' : productId ? 'product_recent' : 'recent',
          displayedCount: merged.length,
          reviews: merged,
        },
      })
    })
  } catch (error) {
    console.error('Supplier reviews GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
