import { NextRequest, NextResponse } from 'next/server'
import { platformDiscountsAvailable, PLATFORM_DISCOUNT_REASON, unavailableProgram } from '@/lib/merchandising-availability'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { tapAllAdmins } from '@/lib/warehouses'
import { promotionAdminSchema, normalizePromotionInput, shapePromotion } from '@/lib/promotions-admin'

/**
 * Task 100 — PLATFORM PROMOTION ADMIN RAIL. "Everything here connects to
 * admin": campaigns are admin-curated, pinned to real products through
 * promotionProducts, and the public/pricing rails only ever serve what this
 * console wrote. House contract: requireUserType 401-first, rate limits,
 * Zod STRICT, at-least-one product pin with phantom rejection, audits +
 * admin-room taps.
 */

/** Validate every pinned id is a REAL product row — a phantom pin is a 400 naming it. */
async function validatePinnedProducts(ids: string[]) {
  const unique = [...new Set(ids)]
  const found = await db.products.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  })
  const foundIds = new Set(found.map((p) => p.id))
  const missing = unique.filter((id) => !foundIds.has(id))
  return { found, missing }
}

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.authenticated ? 'Forbidden' : 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'admin-promotions-list', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const [promotions] = await Promise.all([
      db.promotions.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          products: { include: { product: { select: { id: true, name: true } } } },
          // Task 115: the owner split — supplierId NULL rows are the
          // platform's own; SET rows are a seller's campaign (seller-funded).
          supplier: { select: { companyName: true } },
        },
      }),
    ])
    const now = new Date()
    const live = promotions.filter(p => (p.supplierId || platformDiscountsAvailable()) && p.isActive && p.validFrom <= now && p.validUntil >= now && (p.usageLimit === null || p.usedCount < p.usageLimit)).length
    const stats = { total: promotions.length, live, notActive: promotions.length - live }
    return NextResponse.json({
      success: true,
      data: promotions.map((p) => ({
        ...shapePromotion(
          p,
          p.products.map((pp) => ({ id: pp.product.id, name: pp.product.name }))
        ),
        supplierId: p.supplierId,
        ownerType: p.supplierId ? 'seller' : 'platform',
        ownerName: p.supplier ? p.supplier.companyName : 'Platform',
      })),
      stats,
      platformProgram: unavailableProgram(PLATFORM_DISCOUNT_REASON),
    })
  } catch (error) {
    console.error('Admin promotions GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.authenticated ? 'Forbidden' : 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'admin-promotions-write', 20, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const parsed = promotionAdminSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid promotion payload' },
        { status: 400 }
      )
    }
    const input = normalizePromotionInput(parsed.data)
    if (input.isActive && !platformDiscountsAvailable()) return NextResponse.json({ error: PLATFORM_DISCOUNT_REASON, ...unavailableProgram(PLATFORM_DISCOUNT_REASON) }, { status: 409 })

    const { found, missing } = await validatePinnedProducts(parsed.data.productIds)
    if (missing.length > 0) {
      return NextResponse.json(
        { error: `Unknown product${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}` },
        { status: 400 }
      )
    }

    const created = await db.$transaction(async (tx) => {
      const row = await tx.promotions.create({ data: input })
      await tx.promotionProducts.createMany({
        data: found.map((p) => ({ promotionId: row.id, productId: p.id })),
      })
      return row
    })

    await db.auditLogs.create({
      data: {
        actorId: auth.user.id,
        action: 'promotion_created',
        entityType: 'promotions',
        entityId: created.id,
        metadata: JSON.stringify({
          name: created.name,
          type: created.type,
          value: created.value,
          pinnedCount: found.length,
          isActive: created.isActive,
        }),
      },
    })
    void tapAllAdmins('promotion:changed', {
      action: 'created',
      promotionId: created.id,
      name: created.name,
      pinnedCount: found.length,
    })

    return NextResponse.json({ success: true, data: shapePromotion(created, found) }, { status: 201 })
  } catch (error) {
    console.error('Admin promotions POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
