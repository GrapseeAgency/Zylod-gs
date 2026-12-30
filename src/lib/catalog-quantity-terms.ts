import {exactOrdinaryAmounts} from '@/lib/ordinary-settlement'
import type { Prisma } from '@prisma/client'
import { PricingError, resolveUnitPrice, type PricingVariantRef, type ResolvedUnitPrice } from '@/lib/wholesale-pricing'

type Basis = {
  productId: string
  currency: string
  moq: number
  maxOrderQty: number | null
  availableStock: number
}

type Issue = 'unsupported_currency' | 'invalid_quantity' | 'below_current_moq' | 'above_current_maximum' |
  'insufficient_stock' | 'pricing_unavailable' | 'variant_required'

export type CatalogQuantityTerms = {
  quantity: number
  unitPrice: number | null
  priceSource: ResolvedUnitPrice['priceSource'] | null
  appliedTierId: string | null
  lineTotal: number | null
  issue: Issue | null
}

/** A catalog preview is merchandise at a specified quantity, not an offer
 * to ship, reserve inventory or retain this price after a future cart merge. */
export async function catalogQuantityTerms(
  tx: Prisma.TransactionClient,
  current: Basis,
  quantity: number,
  variant: PricingVariantRef | null,
  needsVariant = false,
): Promise<CatalogQuantityTerms> {
  const unavailable = (issue: Issue): CatalogQuantityTerms =>
    ({ quantity, issue, unitPrice: null, priceSource: null, appliedTierId: null, lineTotal: null })

  if (needsVariant) return unavailable('variant_required')
  if (current.currency !== 'BDT') return unavailable('unsupported_currency')
  if (!Number.isFinite(quantity) || quantity <= 0 || Math.round(quantity * 100) / 100 !== quantity) {
    return unavailable('invalid_quantity')
  }
  if (quantity < current.moq) return unavailable('below_current_moq')
  if (quantity > 10000 || (current.maxOrderQty !== null && quantity > current.maxOrderQty)) {
    return unavailable('above_current_maximum')
  }
  if (quantity > current.availableStock) return unavailable('insufficient_stock')

  try {
    const price = await resolveUnitPrice(tx, current.productId, quantity, variant)
    if (!Number.isFinite(price.unitPrice) || price.unitPrice <= 0) return unavailable('pricing_unavailable')
    return { quantity, unitPrice: price.unitPrice, priceSource: price.priceSource, appliedTierId: price.appliedTierId,
      lineTotal: exactOrdinaryAmounts([{unitPrice:price.unitPrice,quantity}])?.payable ?? Math.round(price.unitPrice * quantity * 100) / 100, issue: null }
  } catch (error) {
    if (!(error instanceof PricingError)) throw error
    return unavailable('pricing_unavailable')
  }
}
