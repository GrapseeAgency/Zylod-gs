import type { Prisma } from '@prisma/client'
import type { AuthUser } from '@/lib/auth'

/** Public feedback is part of the product's public presentation. The owning
 * supplier and admin retain the same preview as the product detail endpoint.
 * Buyer-owned history and exact filing receipts are separate from this read. */
export async function mayReadProductReviews(
  tx: Pick<Prisma.TransactionClient, 'products'>, productId: string, actor: AuthUser | null | undefined
) {
  const product = await tx.products.findUnique({
    where: { id: productId }, select: { isActive: true, isApproved: true, supplier: { select: { userId: true } } },
  })
  return Boolean(product && ((product.isActive && product.isApproved)
    || actor && (actor.userType === 'admin' || actor.id === product.supplier.userId)))
}
export const reviewPublicationHeaders = { 'Cache-Control': 'private, no-store' }
