import type { Prisma } from '@prisma/client'
import { inventoryChange, InventoryGridError } from './inventory-quantity-grid'

export class CheckoutStockError extends Error {
  constructor(message: string, readonly available: number) { super(message) }
}

function checkedChange(balance: number, difference: number, insufficient: string) {
  try { return inventoryChange(balance, difference) } catch (error) {
    if (!(error instanceof InventoryGridError)) throw error
    if (error.reason === 'insufficient') throw new CheckoutStockError(insufficient, error.available ?? 0)
    throw new CheckoutStockError('The recorded inventory must be reconciled before ordering.', balance)
  }
}

export function checkPurchaseBalance(balance: number, quantity: number, insufficient: string) {
  if (!Number.isFinite(quantity) || quantity <= 0) throw new CheckoutStockError('A positive purchase quantity is required.', balance)
  return checkedChange(balance, -quantity, insufficient)
}

/** Reserve an order line in its existing checkout transaction. Compare the
 * same previously read balances (and parent revision), store exact new grid
 * values, and return the after-values for the existing post-commit feed. */
export async function reserveCheckoutStock(
  tx: Prisma.TransactionClient,
  line: { productId: string; variantId?: string | null; quantity: number },
) {
  const { productId, variantId, quantity } = line
  const product = await tx.products.findUnique({ where: { id: productId },
    select: { stockQuantity: true, soldCount: true, inventoryRevision: true } })
  if (!product) throw new CheckoutStockError('Product is no longer available.', 0)
  const stock = checkPurchaseBalance(product.stockQuantity, quantity, 'Insufficient remaining product stock')
  const sold = checkedChange(product.soldCount, quantity, 'The recorded sold count must be reconciled.')
  if (variantId) {
    const variant = await tx.productVariants.findFirst({ where: { id: variantId, productId },
      select: { stockQuantity: true, variantName: true, variantValue: true } })
    if (!variant) throw new CheckoutStockError('The selected product variant is no longer available.', 0)
    const reserved = checkPurchaseBalance(variant.stockQuantity, quantity, `Insufficient stock for ${variant.variantName} ${variant.variantValue}`.trim())
    const updated = await tx.productVariants.updateMany({ where: { id: variantId, productId, stockQuantity: reserved.matches },
      data: { stockQuantity: reserved.next } })
    if (updated.count !== 1) throw new CheckoutStockError('Variant inventory changed. Review the current stock and retry.', variant.stockQuantity)
  }
  const updated = await tx.products.updateMany({ where: { id: productId, stockQuantity: stock.matches,
    soldCount: sold.matches, inventoryRevision: product.inventoryRevision },
    data: { stockQuantity: stock.next, soldCount: sold.next, inventoryRevision: { increment: 1 } } })
  if (updated.count !== 1) throw new CheckoutStockError('Product inventory changed. Review the current stock and retry.', product.stockQuantity)
  return { stockQuantity: stock.next, soldCount: sold.next }
}
