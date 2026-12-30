import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { mayReadProductReviews, reviewPublicationHeaders } from '@/lib/product-review-publication'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { buyerHasDeliveredProduct, requireNewRootReview, refreshRootReviewRating, RootReviewAlreadyExists } from '@/lib/review-purchase-evidence'
import { productReviewArchivePage } from '@/lib/product-review-archive'
import { storedReviewMediaReferences } from '@/lib/review-media-references'
import { publicReviewActorSelect, reviewPublicAuthor, type PublicReviewActor } from '@/lib/review-public-author'
import { recordedProductReplyId, recordProductReplyReceipt, replyIntentHash, ReplyReceiptConflict } from '@/lib/product-review-reply-receipt'

function mapReview(review: {
  id: string
  rating: number
  comment: string | null
  images: string | null
  verifiedPurchase: boolean
  replyToId: string | null
  createdAt: Date
  buyer: PublicReviewActor
}) {
  return {
    id: review.id,
    rating: review.rating,
    comment: review.comment,
    images: storedReviewMediaReferences(review.images),
    verifiedPurchase: review.verifiedPurchase,
    replyToId: review.replyToId,
    createdAt: review.createdAt,
    author: reviewPublicAuthor(review.buyer),
    buyer: {
      id: review.buyer.id,
      name: review.buyer.buyerProfile?.fullName || 'Anonymous',
      businessName: review.buyer.buyerProfile?.businessName || null,
      businessType: review.buyer.buyerProfile?.businessType || null,
    },
    sentiment: review.replyToId ? null : review.rating >= 4 ? 'positive' : review.rating === 3 ? 'neutral' : 'negative',
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await authenticateRequest(request)
    return await db.$transaction(async tx => {
      if (!await mayReadProductReviews(tx, id, auth.authenticated ? auth.user : null))
        return NextResponse.json({ error: 'Product not found' }, { status:404, headers:reviewPublicationHeaders })
      const window = await productReviewArchivePage(tx, id, request.nextUrl.searchParams)
      if (!window) return NextResponse.json({ error: 'Review position changed; start a new page.' }, { status: 400 })

      const rows = await tx.reviews.findMany({
        where: { id: { in: window.ids }, productId: id, replyToId: null },
        include: {
          buyer: { select: publicReviewActorSelect },
          replies: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            include: {
              buyer: { select: publicReviewActorSelect },
            },
          },
        },
      })
      const byId = new Map(rows.map(row => [row.id,row]))
      const reviews = window.ids.flatMap(id => { const row = byId.get(id); return row ? [row] : [] })

      // The existing summary covers ALL root reviews, separately from a
      // filtered page count. Aggregate real ratings without hydrating history
      // comments or counting nonrating threaded replies.
      const groups = await tx.reviews.groupBy({ where: { productId:id, replyToId:null }, by:['rating'], _count:{_all:true} })
      const totalReviews = groups.reduce((n,g) => n + g._count._all,0)
      const avgRating = totalReviews ? groups.reduce((n,g) => n + g.rating*g._count._all,0) / totalReviews : 0
      const countOf = (rating: number) => groups.find(g => g.rating === rating)?._count._all ?? 0
      const ratingDistribution = [1,2,3,4,5].map(rating => ({
        rating, count: countOf(rating), percentage: totalReviews ? Math.round(countOf(rating)*100/totalReviews) : 0,
      }))
      const sentimentSummary = {
        positive: groups.filter(g => g.rating >= 4).reduce((n,g)=>n+g._count._all,0),
        neutral: countOf(3),
        negative: groups.filter(g => g.rating <= 2).reduce((n,g)=>n+g._count._all,0),
      }

      // Map reviews with buyer info + nested replies
      const mappedReviews = reviews.map(review => ({
        ...mapReview(review),
        replies: (review.replies || []).map(reply => mapReview(reply)),
      }))

      return NextResponse.json({
        success: true,
        data: {
          reviews: mappedReviews,
          summary: {
            avgRating: Math.round(avgRating * 10) / 10,
            totalReviews,
            ratingDistribution,
            sentimentSummary,
          },
        },
        pagination: window.pagination,
      }, {headers:reviewPublicationHeaders})
    })
  } catch (error) {
    console.error('Product reviews GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Authenticate — buyer identity comes from the token, never the body
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'reviews-product-create', 5, 60000)
    if (!rl.ok) return rateLimitResponse(rl)

    const buyerId = auth.user.id

    const { id } = await params
    const body = await request.json()
    const { rating, comment, images, replyToId } = body

    // Validate required fields
    if (!rating && !replyToId) {
      return NextResponse.json(
        { error: 'rating or replyToId is required' },
        { status: 400 }
      )
    }

    // For a top-level review, rating must be 1-5
    if (!replyToId && (typeof rating !== 'number' || rating < 1 || rating > 5)) {
      return NextResponse.json(
        { error: 'rating must be a number between 1 and 5' },
        { status: 400 }
      )
    }

    // Verify product exists
    const product = await db.products.findUnique({ where: { id } })
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    // Verify buyer exists
    const buyer = await db.users.findUnique({ where: { id: buyerId } })
    if (!buyer) {
      return NextResponse.json({ error: 'Buyer not found' }, { status: 404 })
    }

    // If replying, verify target review exists and belongs to this product
    if (replyToId) {
      const target = await db.reviews.findFirst({
        where: { id: replyToId, productId: id },
        select: { id: true },
      })
      if (!target) {
        return NextResponse.json({ error: 'Reply target review not found' }, { status: 404 })
      }
    }

    // Validate images array (strings)
    let imagesJson: string | null = null
    if (Array.isArray(images) && images.length > 0) {
      const valid = images.filter((u): u is string => typeof u === 'string' && u.startsWith('/'))
      if (valid.length > 0) imagesJson = JSON.stringify(valid.slice(0, 6))
    }

    const rawKey = replyToId ? request.headers.get('Idempotency-Key') : null
    const key = rawKey || null
    if (key && !/^[A-Za-z0-9_-]{16,100}$/.test(key))
      return NextResponse.json({ error: 'Use a valid reply retry key.' }, { status: 400 })
    const replyIntent = replyToId ? { productId: id, replyToId, comment: comment || null, images: imagesJson } : null
    const hash = key && replyIntent ? replyIntentHash(replyIntent) : null

    const result = await checkoutTransaction(!replyToId || !!key, async tx => {
      if (!replyToId) await requireNewRootReview(tx, buyerId, id)
      if (replyIntent && key && hash) {
        const priorId = await recordedProductReplyId(tx, buyerId, key, hash)
        if (priorId) {
          const prior = await tx.reviews.findFirst({
            where: { id: priorId, productId: id, buyerId, replyToId, rating: 0, verifiedPurchase: false,
              comment: replyIntent.comment, images: replyIntent.images },
            include: { buyer: { select: publicReviewActorSelect } },
          })
          if (!prior) throw new ReplyReceiptConflict('Earlier recorded reply is unavailable; reload the actual review thread.', priorId)
          return { review: prior, replayed: true }
        }
      }
      const verifiedPurchase = !replyToId && await buyerHasDeliveredProduct(tx, buyerId, id)
      const created = await tx.reviews.create({
        data: { productId: id, buyerId, rating: replyToId ? 0 : rating,
          comment: comment || null, images: imagesJson, verifiedPurchase, replyToId: replyToId || null },
        include: { buyer: { select: publicReviewActorSelect } },
      })
      if (!replyToId) await refreshRootReviewRating(tx, id)
      if (replyIntent && key && hash) await recordProductReplyReceipt(tx, buyerId, key, hash, replyIntent, created.id)
      return { review: created, replayed: false }
    })

    return NextResponse.json({ success: true, data: mapReview(result.review), replayed: result.replayed },
      { status: result.replayed ? 200 : 201 })
  } catch (error) {
    if (error instanceof ReplyReceiptConflict) return NextResponse.json({ error: error.message, existingReplyId: error.existingReplyId }, { status: 409 })
    if (error instanceof RootReviewAlreadyExists) return NextResponse.json({ error: 'You have already reviewed this product', existingReviewId: error.reviewId }, { status: 409 })
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'Review submission is temporarily busy. Reload the product reviews and retry if needed.' }, { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Product review POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
