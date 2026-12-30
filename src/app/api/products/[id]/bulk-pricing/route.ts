import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { catalogQuantityTerms } from '@/lib/catalog-quantity-terms'
import { explicitWholesaleHundredths } from '@/lib/explicit-wholesale-decimal'
import {rfqSku} from '@/lib/rfq-offer'
import {sampleItem} from '@/lib/sample-request-terms'
import {isUsableReviewedPurchaseBasis} from '@/lib/purchase-basis-precondition'
import { isCheckoutBusy } from '@/lib/checkout-write'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const query = request.nextUrl.searchParams
  const entered = query.get('quantity')
  const hundredths = entered === null ? null : explicitWholesaleHundredths(entered, 10000)
  if (entered !== null && (!hundredths || hundredths <= 0)) {
    return NextResponse.json({ error: 'Enter a positive quantity up to 10,000, with no more than two decimal places.' }, { status: 400 })
  }
  const variantId = query.get('variantId')
  if (variantId !== null && (!variantId.trim() || variantId.length > 120)) {
    return NextResponse.json({ error: 'Invalid variant selection.' }, { status: 400 })
  }
  try {
    const data = await db.$transaction(async (tx) => {
      const row = await tx.products.findFirst({
        where: { id, isActive: true, isApproved: true },
        select: {
          id: true, name: true, slug: true, sku: true, basePrice: true, currency: true, unit: true, bundleSize: true,
          moq: true, maxOrderQty: true, stockQuantity: true, thumbnailUrl: true, description: true,
          supplier: { select: { id: true, companyName: true, verificationStatus: true, ratingAvg: true } },
          category: { select: { id: true, name: true, slug: true } },
          priceTiers: { orderBy: { minQty: 'asc' } },
          variants: { orderBy: { id: 'asc' }, select: { id: true, productId: true, sku: true,
            variantName: true, variantValue: true, stockQuantity: true, priceOverride: true } },
        },
      })
      if (!row) return null
      const { variants, priceTiers: sourceTiers, ...product } = row
      const variant = variants.find(v => v.id === variantId) ?? null
      if (variantId && !variant) return null
      const needsVariant = !variant && variants.length > 0
      const quantity = hundredths === null ? product.moq : hundredths / 100
      const availableStock = Math.min(product.stockQuantity, variant?.stockQuantity ?? product.stockQuantity)
      const usableBasis=isUsableReviewedPurchaseBasis(product)
      const bundleSize=usableBasis&&product.bundleSize===1?null:product.bundleSize
      const sku=usableBasis?rfqSku({...product,supplierId:product.supplier.id},variant):null
      const reviewedItem=sku?sampleItem(sku,variants.length>0):null
      const rawTerms = await catalogQuantityTerms(tx, { productId: id, currency: product.currency, moq: product.moq,
        maxOrderQty: product.maxOrderQty, availableStock }, quantity, variant, needsVariant)
      const terms=reviewedItem?rawTerms:{...rawTerms,issue:'invalid_purchase_basis',unitPrice:null,lineTotal:null,appliedTierId:null,priceSource:null}
      const priceTiers = sourceTiers.map((tier, index) => ({
        id: tier.id, tier: index + 1, minQty: tier.minQty, maxQty: tier.maxQty, pricePerUnit: tier.pricePerUnit,
        discountPercent: product.basePrice > 0 ? Math.round((1 - tier.pricePerUnit / product.basePrice) * 100) : 0,
        label: tier.maxQty === null ? `${tier.minQty}+` : `${tier.minQty}-${tier.maxQty}`,
        status: 'available' as const, // filed parent price ladder; applicability is in quote/currentTier, not this label
      }))
      return {
        product, priceTiers, currentTier: terms.appliedTierId ? priceTiers.find(t => t.id === terms.appliedTierId) ?? null : null,
        variantOptions: variants.map(v => ({ id: v.id, sku: v.sku, variantName: v.variantName, variantValue: v.variantValue,
          availableStock: Math.min(v.stockQuantity, product.stockQuantity), priceOverride: v.priceOverride })),
        stockInfo: { inStock: availableStock > 0, quantity: availableStock, shipsBy: null,
          basis: variant ? 'selected_variant' : needsVariant ? 'product_aggregate' : 'product' },
        quote: { ...terms,reviewedItem, productId: id, variantId: variant?.id ?? null, productSku: product.sku, variantSku: variant?.sku ?? null,
          supplierId: product.supplier.id, unit: usableBasis&&bundleSize ? 'bundle' : product.unit, baseUnit: product.unit, bundleSize,
          currency: product.currency, pricingBasis: 'catalog_quantity_before_cart_merges_discounts_or_shipping' },
      }
    }, { maxWait: 5000, timeout: 10000 })
    if (!data) return NextResponse.json({ error: 'Listed product or selected variant not found.' }, { status: 404 })
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'Catalog temporarily busy. Retry this lookup.' },
      { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Bulk pricing error:', error)
    return NextResponse.json({ error: 'Bulk pricing unavailable.' }, { status: 500 })
  }
}
