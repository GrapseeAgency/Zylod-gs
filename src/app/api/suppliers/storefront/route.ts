import {saveStorefront,storefrontWriteFailure} from '@/lib/save-storefront-sections'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'

/**
 * GET /api/suppliers/storefront — fetch supplier's storefront customization.
 * Requires supplier or admin auth.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    const supplier = await db.supplierProfiles.findUnique({
      where: { userId },
      select: {
        id: true, companyName: true, verificationStatus: true,
        ratingAvg: true, ratingCount: true,
      },
    })

    if (!supplier) {
      return NextResponse.json({ error: 'Supplier profile not found' }, { status: 404 })
    }

    let customization = await db.sellerStoreCustomizations.findUnique({
      where: { supplierId: supplier.id },
    })

    // Auto-create if missing
    if (!customization) {
      customization = await db.sellerStoreCustomizations.create({
        data: { supplierId: supplier.id },
      })
    }

    // Product counts
    const [totalProducts, activeProducts] = await Promise.all([
      db.products.count({ where: { supplierId: supplier.id } }),
      db.products.count({ where: { supplierId: supplier.id, isActive: true, isApproved: true } }),
    ])

    return NextResponse.json({
      success: true,
      data: {
        supplier: {
          id: supplier.id,
          companyName: supplier.companyName,
          ratingAvg: supplier.ratingAvg,
          ratingCount: supplier.ratingCount,
          verificationStatus: supplier.verificationStatus,
        },
        customization: {
          id: customization.id,
          bannerUrl: customization.bannerUrl,
          logoUrl: customization.logoUrl,
          theme: customization.theme,
          layout: customization.layout,
          font: customization.font,
          customSections: customization.customSections,
          showRatings: customization.showRatings,
          showContactInfo: customization.showContactInfo,
          showCategories: customization.showCategories,
          showRecentOrders: customization.showRecentOrders,
        },
        stats: { totalProducts, activeProducts },
      },
    })
  } catch (error) {
    console.error('Storefront GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * PUT /api/suppliers/storefront — update storefront customization.
 */
export async function PUT(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'suppliers-storefront-put', 20, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const body = await request.json()

    const supplier = await db.supplierProfiles.findUnique({
      where: { userId: auth.user.id },
      select: { id: true },
    })
    if (!supplier) {
      return NextResponse.json({ error: 'Supplier profile not found' }, { status: 404 })
    }

    const customization=await saveStorefront(supplier.id,body)

    return NextResponse.json({ success: true, data: customization })
  } catch (error) {
    const refusal=storefrontWriteFailure(error);if(refusal)return refusal
    console.error('Storefront PUT error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
