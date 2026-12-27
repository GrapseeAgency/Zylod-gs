import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

/**
 * GET /api/deals/exclusive — REAL active promotion deals (t187-d).
 *
 * The old route invented a 15–35% discount by list index, a fake
 * "Verified Direct Mill" factory name, a fake requiredTier assigned by idx
 * parity, and a fake expiresInHours countdown — none of which exist in the
 * schema. The only REAL deal engine on Zylod is the promotions table, so
 * this returns currently-active campaigns joined to their live, approved
 * products. dealPriceBDT is derived from the campaign's REAL type/value
 * terms — the same terms the checkout pricing engine applies. For campaign
 * types that have no per-unit price (bogo/bundle) dealPriceBDT is null and
 * the UI shows the real base price without an invented discount.
 */
export async function GET(_request: NextRequest) {
  try {
    const now = new Date()
    const promoProducts = await db.promotionProducts.findMany({
      where: {
        promotion: { supplierId: { not: null }, isActive: true, validFrom: { lte: now }, validUntil: { gte: now } },
        product: { isActive: true, isApproved: true, stockQuantity: { gt: 0 } },
      },
      include: {
        promotion: {
          select: {
            id: true, name: true, description: true, type: true, value: true, supplierId: true, usageLimit: true, usedCount: true,
            minOrderAmount: true, maxDiscount: true, validUntil: true,
          },
        },
        product: {
          select: {
            id: true, name: true, slug: true, basePrice: true, moq: true,
            stockQuantity: true, thumbnailUrl: true, supplierId: true,
            supplier: { select: { companyName: true } },
          },
        },
      },
    })

    // Soonest-ending campaigns first (real urgency, not an invented clock).
    promoProducts.sort(
      (a, b) => a.promotion.validUntil.getTime() - b.promotion.validUntil.getTime()
    )

    const deals = promoProducts.filter(pp => pp.promotion.supplierId === pp.product.supplierId && ['percentage','fixed'].includes(pp.promotion.type) && (pp.promotion.usageLimit === null || pp.promotion.usedCount < pp.promotion.usageLimit)).slice(0, 20).map((pp) => {
      const p = pp.product
      const promo = pp.promotion
      // Campaign discount applies to the whole eligible order subtotal, not
      // each unit. MOQ, tier price, floor/cap and best-campaign choice matter.
      // Never advertise a fabricated per-unit sale price.
      return {
        id: `promo-deal-${pp.id}`,
        productId: p.id,
        name: p.name,
        slug: p.slug,
        thumbnailUrl: p.thumbnailUrl,
        supplierName: p.supplier?.companyName || null,
        regularPriceBDT: p.basePrice,
        dealPriceBDT: null,
        pricingBasis: 'eligible_pinned_order_subtotal',
        promotionValue: promo.value,
        maxDiscount: promo.maxDiscount,
        promotionName: promo.name,
        promotionType: promo.type,
        minOrderAmount: promo.minOrderAmount,
        validUntil: promo.validUntil.toISOString(),
        moq: p.moq,
        stockAvailable: p.stockQuantity,
      }
    })

    return NextResponse.json({ success: true, data: deals })
  } catch (error) {
    console.error('Exclusive deals GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
