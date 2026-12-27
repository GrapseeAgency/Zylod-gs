import type { Prisma } from '@prisma/client'

/** Existing verified-purchase policy: the reviewer actually has a delivered
 * shipment containing this product, not merely a pending/cancelled order. */
export async function buyerHasDeliveredProduct(tx: Prisma.TransactionClient, buyerId: string, productId: string) {
  return Boolean(await tx.orderItems.findFirst({
    where: { productId, subOrder: { status: 'delivered', order: { buyerId } } },
    select: { id: true },
  }))
}

export class RootReviewAlreadyExists extends Error {
  constructor(readonly reviewId: string) { super('You have already reviewed this product.') }
}

/** Check the existing one-root-review rule inside the same transaction as
 * creation and aggregate projection. Historical root rows are not rewritten. */
export async function requireNewRootReview(tx: Prisma.TransactionClient, buyerId: string, productId: string) {
  const existing = await tx.reviews.findFirst({ where: { buyerId, productId, replyToId: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } })
  if (existing) throw new RootReviewAlreadyExists(existing.id)
}

/** A threaded reply is commentary with no product rating. Every catalog
 * write path uses the real top-level reviews only, as the product read does. */
export async function refreshRootReviewRating(tx: Prisma.TransactionClient, productId: string) {
  const agg = await tx.reviews.aggregate({
    where: { productId, replyToId: null }, _avg: { rating: true }, _count: { id: true },
  })
  await tx.products.update({ where: { id: productId },
    data: { ratingAvg: Math.round((agg._avg.rating ?? 0) * 10) / 10, reviewCount: agg._count.id } })
}
