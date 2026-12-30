import { isUsableReviewedPurchaseBasis, reviewedPurchaseUnitLabel } from './purchase-basis-precondition'
import { formatSettlementBdt } from './settlement-display'
import { exactPurchaseQuantity } from './purchase-quantity'

type Listing = {
  unit: string; bundleSize: number|null; moq: number; basePrice: number; currency: string;
  priceTiers: { minQty:number; maxQty:number|null; pricePerUnit:number }[];
  _count: { variants:number }
}

/** Public preview only: no selected variant, checkout price, stock or freight promise. */
export function publicListingTerms(p: Listing) {
  const basis = { unit:p.unit, bundleSize:p.bundleSize }
  const unit = isUsableReviewedPurchaseBasis(basis) ? reviewedPurchaseUnitLabel(basis) : null
  const qty = exactPurchaseQuantity(p.moq)
  const minimum = unit && qty !== null ? 'Minimum order: '+qty.toLocaleString('en-BD')+' '+unit : 'Minimum order unavailable'
  const hasOptions = p._count.variants > 0
  const tier = qty === null || hasOptions ? undefined : p.priceTiers.find(t => t.minQty <= qty && (t.maxQty === null || qty <= t.maxQty))
  const amount = tier?.pricePerUnit ?? p.basePrice
  const validPrice = !!unit && p.currency === 'BDT' && exactPurchaseQuantity(amount) !== null
  const priceLabel = validPrice ? (hasOptions ? 'Listing base price: ' : 'Price at minimum: ') + formatSettlementBdt(amount)+' / '+unit : null
  return {
    minimum,
    priceLabel: qty !== null || hasOptions ? priceLabel : null,
    goods: validPrice && !hasOptions && qty !== null ? formatSettlementBdt(Math.round(amount*qty*100)/100) : null,
    hasOptions,
  }
}
