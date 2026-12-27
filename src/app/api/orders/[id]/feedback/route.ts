import { createHash } from 'node:crypto'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { buyerHasDeliveredProduct, refreshRootReviewRating } from '@/lib/review-purchase-evidence'
import type { reviews } from '@prisma/client'

/** Existing order feedback is one real top-level review per delivered
 * product, respecting the catalog's one-review-per-buyer/product policy.
 * Unreceived products are not silently reviewed. A mixed parent order may
 * have a delivered shipment and another still in transit.
 */
type ReviewRef = { id: string; productId: string; rating: number; verifiedPurchase: boolean; createdAt: string }
type Details = { productQuality: number; deliverySpeed: number; packaging: number; supplierCommunication: number }
type FeedbackReceipt = {
  id: string; feedbackRecordId: string; orderId: string
  ratings: Details & { overall: number }
  reviewTitle: string; reviewText: string; recommend: boolean; photos: string[]
  submittedAt: string; eligibleProductIds: string[]; unavailableProductIds: string[]
  createdReviews: ReviewRef[]; existingReviews: ReviewRef[]
}
class FeedbackProblem extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: Record<string, unknown>) { super(message) }
}
function reviewRef(row: Pick<reviews, 'id' | 'productId' | 'rating' | 'verifiedPurchase' | 'createdAt'>): ReviewRef {
  return { id: row.id, productId: row.productId, rating: row.rating, verifiedPurchase: row.verifiedPurchase, createdAt: row.createdAt.toISOString() }
}
/** Only a new, real recorded receipt with the same exact request and still
 * present actual review rows can be replayed. Earlier audit-only history
 * without an immutable receipt is never reconstructed. */
function recordedFeedback(log: { id: string; metadata: string | null; createdAt: Date }, orderId: string,
  requestHash: string, actual: ReadonlyMap<string, ReviewRef>) {
  try {
    const saved = JSON.parse(log.metadata || '')
    const r: FeedbackReceipt = saved.feedbackReceipt
    if (saved.receiptVersion !== 1 || saved.feedbackRequestHash !== requestHash || !r ||
        r.id !== log.id || r.feedbackRecordId !== log.id || r.orderId !== orderId ||
        r.submittedAt !== log.createdAt.toISOString() ||
        !Array.isArray(r.createdReviews) || !r.createdReviews.length || !Array.isArray(r.existingReviews) ||
        !Array.isArray(r.eligibleProductIds) || !Array.isArray(r.unavailableProductIds)) return null
    const refs = [...r.createdReviews, ...r.existingReviews]
    if (refs.some(ref => {
      const row = actual.get(ref?.id)
      return !row || row.productId !== ref.productId || row.rating !== ref.rating ||
        row.verifiedPurchase !== ref.verifiedPurchase || row.createdAt !== ref.createdAt
    })) return null
    return r
  } catch { return null }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const rl = checkRateLimit(request, 'order-feedback', 5, 60000)
    if (!rl.ok) return rateLimitResponse(rl)

    const { id } = await params, actorId = auth.user.id, isAdmin = auth.user.userType === 'admin'
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Invalid feedback payload' }, { status: 400 })
    const overallRating = body.overallRating
    if (!Number.isInteger(overallRating) || overallRating < 1 || overallRating > 5)
      return NextResponse.json({ error: 'Overall rating is required (integer 1-5)' }, { status: 400 })
    const detailFields = ['productQuality', 'deliverySpeed', 'packaging', 'supplierCommunication'] as const
    if (detailFields.some(field => body[field] != null && (!Number.isInteger(body[field]) || body[field] < 0 || body[field] > 5)))
      return NextResponse.json({ error: 'Detailed ratings must be whole numbers from 0 to 5.' }, { status: 400 })
    const detailRatings: Details = { productQuality: body.productQuality ?? 0, deliverySpeed: body.deliverySpeed ?? 0,
      packaging: body.packaging ?? 0, supplierCommunication: body.supplierCommunication ?? 0 }
    if ((body.reviewTitle != null && typeof body.reviewTitle !== 'string') ||
        (body.reviewText != null && typeof body.reviewText !== 'string') ||
        (body.recommend != null && typeof body.recommend !== 'boolean'))
      return NextResponse.json({ error: 'Invalid review text or recommendation.' }, { status: 400 })
    if (body.productIds != null && (!Array.isArray(body.productIds) || body.productIds.some((x: unknown) => typeof x !== 'string' || !x)))
      return NextResponse.json({ error: 'Choose actual order products to review.' }, { status: 400 })
    const chosen: string[] | null = Array.isArray(body.productIds) && body.productIds.length ? [...new Set<string>(body.productIds)].sort() : null
    const reviewTitle = body.reviewTitle || '', reviewText = body.reviewText || '', recommend = body.recommend ?? true
    const photos: string[] = Array.isArray(body.photos) ? body.photos.filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('/')).slice(0, 6) : []
    const imagesJson = photos.length ? JSON.stringify(photos) : null

    const result = await checkoutTransaction(true, async tx => {
      const order = await tx.orders.findUnique({ where: { id }, select: { id: true, buyerId: true } })
      if (!order) throw new FeedbackProblem('Order not found', 404)
      if (order.buyerId !== actorId && !isAdmin) throw new FeedbackProblem('Not authorized', 403)

      const lines = await tx.orderItems.findMany({ where: { subOrder: { orderId: id } },
        select: { productId: true, subOrder: { select: { status: true } } } })
      const all = [...new Set(lines.map(line => line.productId))].sort()
      const delivered = new Set(lines.filter(line => line.subOrder.status === 'delivered').map(line => line.productId))
      const selected = chosen ?? all
      const eligibleProductIds = selected.filter(productId => delivered.has(productId))
      const unavailableProductIds = selected.filter(productId => !delivered.has(productId))
      if (chosen && unavailableProductIds.length) throw new FeedbackProblem(
        'Review only selected products from delivered shipments on this order.', 422, 'ORDER_FEEDBACK_SELECTION', { eligibleProductIds, unavailableProductIds })
      if (!eligibleProductIds.length) throw new FeedbackProblem(
        'Order feedback is available for delivered products only.', 409, 'ORDER_FEEDBACK_NO_DELIVERED_PRODUCTS', { eligibleProductIds, unavailableProductIds })

      // The same established catalog root-review rule, checked atomically
      // with delivered evidence and rating updates. Do not modify old reviews.
      const existing = (await tx.reviews.findMany({ where: { buyerId: actorId, productId: { in: eligibleProductIds }, replyToId: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(reviewRef)
      const already = new Set(existing.map(r => r.productId))
      const pending = eligibleProductIds.filter(productId => !already.has(productId))
      // A later newly delivered product is a different effective review
      // selection from earlier partial order feedback.
      const requestHash = createHash('sha256').update(JSON.stringify({ chosen, eligibleProductIds, unavailableProductIds,
        overallRating, detailRatings, reviewTitle, reviewText, recommend, photos })).digest('hex')
      if (!pending.length) {
        const actual = new Map(existing.map(r => [r.id, r]))
        const logs = await tx.auditLogs.findMany({ where: { actorId, action: 'order_feedback', entityType: 'orders', entityId: id },
          select: { id: true, metadata: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
        for (const log of logs) {
          const receipt = recordedFeedback(log, id, requestHash, actual)
          if (receipt) return { kind: 'replayed' as const, receipt }
        }
        return { kind: 'existing' as const, existingReviews: existing, eligibleProductIds, unavailableProductIds }
      }

      const createdReviews: ReviewRef[] = []
      for (const productId of pending) {
        const row = await tx.reviews.create({ data: {
          productId, buyerId: actorId, rating: overallRating,
          comment: reviewText ? `[${reviewTitle || 'Order review'}] ${reviewText}` : null,
          images: imagesJson, verifiedPurchase: await buyerHasDeliveredProduct(tx, actorId, productId),
        } })
        createdReviews.push(reviewRef(row))
        await refreshRootReviewRating(tx, productId)
      }
      const previousMetadata = { overallRating, detailRatings, reviewTitle, recommend, created: createdReviews.length }
      const log = await tx.auditLogs.create({ data: { actorId, action: 'order_feedback', entityType: 'orders', entityId: id,
        metadata: JSON.stringify(previousMetadata) } })
      const receipt: FeedbackReceipt = {
        id: log.id, feedbackRecordId: log.id, orderId: id, ratings: { overall: overallRating, ...detailRatings },
        reviewTitle, reviewText, recommend, photos, submittedAt: log.createdAt.toISOString(),
        eligibleProductIds, unavailableProductIds, createdReviews, existingReviews: existing,
      }
      await tx.auditLogs.update({ where: { id: log.id }, data: { metadata: JSON.stringify({
        ...previousMetadata, receiptVersion: 1, feedbackRequestHash: requestHash, feedbackReceipt: receipt,
      }) } })
      return { kind: 'created' as const, receipt }
    })

    if (result.kind === 'existing') return NextResponse.json({
      error: 'The delivered products in this selection already have your product reviews. No new review was recorded.',
      code: 'ORDER_FEEDBACK_ALREADY_REVIEWED', alreadyReviewed: true,
      data: { orderId: id, existingReviews: result.existingReviews, eligibleProductIds: result.eligibleProductIds, unavailableProductIds: result.unavailableProductIds },
    }, { status: 409 })
    return NextResponse.json({ success: true, data: result.receipt, replayed: result.kind === 'replayed',
      message: result.kind === 'replayed' ? 'Existing recorded order feedback retrieved. No new review was created.'
        : 'Feedback recorded for the delivered products in this order selection.' })
  } catch (error) {
    if (error instanceof FeedbackProblem) return NextResponse.json({ error: error.message, code: error.code, ...error.details }, { status: error.status })
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'Feedback submission is temporarily busy. Reload the actual reviews before retrying.' }, { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Order feedback API error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
