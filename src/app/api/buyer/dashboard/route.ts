import { buyerDashboardFinances } from '@/lib/buyer-dashboard-finances'
import { followedSupplierWindow } from '@/lib/followed-supplier-window'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

/**
 * GET /api/buyer/dashboard
 * Real stats, recent orders, spending chart, favorite suppliers, wishlist items,
 * recent searches, and coupon savings for the buyer dashboard.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    const [
      finances,
      recentOrders,
      wishlistCount,
      wishlistItems,
      favoriteSuppliersRaw,
      recentSearches,
    ] = await Promise.all([
      buyerDashboardFinances(userId),
      db.orders.findMany({
        where: { buyerId: userId },
        orderBy: { placedAt: 'desc' },
        take: 8,
        include: {
          subOrders: {
            include: {
              items: {
                take: 1,
                include: {
                  product: {
                    select: {
                      id: true,
                      name: true,
                      basePrice: true,
                      supplier: { select: { id: true, companyName: true } },
                      images: { take: 1, orderBy: { sortOrder: 'asc' }, select: { imageUrl: true } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      db.wishlists.count({ where: { buyerId: userId } }),
      db.wishlists.findMany({
        where: { buyerId: userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: {
          product: {
            select: {
              id: true,
              name: true,
              basePrice: true,
              moq: true,
              slug: true,
              supplier: { select: { companyName: true } },
              images: { take: 1, orderBy: { sortOrder: 'asc' }, select: { imageUrl: true } },
            },
          },
        },
      }),
      followedSupplierWindow(userId,'','recent',null,5),
      db.searchHistory.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: { id: true, query: true, createdAt: true },
      }),
    ])

    // Who the buyer follows is an explicit relationship, not a guess based on orders.
    const favoriteSuppliers=favoriteSuppliersRaw.items.map(s=>({id:s.id,name:s.name,
      location:[...new Set([s.city,s.district].filter(Boolean))].join(', '),rating:s.rating??0,
      orderCount:s.orderCount,available:s.available}))

    // Recent activity
    const recentActivity: { type: string; text: string; time: string }[] = []
    for (const o of recentOrders.slice(0, 5)) {
      recentActivity.push({ type: 'order', text: `Order ${o.orderNumber} placed`, time: o.placedAt.toISOString() })
    }
    for (const w of wishlistItems.slice(0, 3)) {
      recentActivity.push({ type: 'wishlist', text: `Added ${w.product?.name || 'item'} to wishlist`, time: w.createdAt.toISOString() })
    }
    recentActivity.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())

    return NextResponse.json({
      success: true,
      data: {
        ...finances,
        stats: { ...finances.stats, wishlistCount },
        recentOrders: recentOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          date: o.placedAt.toISOString(),
          status: o.paymentStatus,
          paymentStatus: o.paymentStatus,
          totalAmount: o.totalAmount,
          itemCount: o.subOrders.reduce((sum, so) => sum + so.items.length, 0),
          summary: o.subOrders[0]?.items[0]?.product.name || 'Order Items',
          supplier: o.subOrders[0]?.items[0]?.product.supplier?.companyName || 'Supplier',
          thumbnailUrl: o.subOrders[0]?.items[0]?.product.images[0]?.imageUrl || null,
        })),
        favoriteSuppliers,
        wishlistItems: wishlistItems.map((w) => ({
          id: w.id,
          productId: w.productId,
          name: w.product?.name || 'Product',
          price: w.product?.basePrice || 0,
          moq: w.product?.moq || 1,
          supplier: w.product?.supplier?.companyName || 'Supplier',
          thumbnailUrl: w.product?.images[0]?.imageUrl || null,
        })),
        recentSearches: recentSearches.map((s) => ({
          id: s.id,
          query: s.query,
          date: s.createdAt.toISOString(),
        })),
        recentActivity,
      },
    })
  } catch (error) {
    console.error('Buyer dashboard GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}