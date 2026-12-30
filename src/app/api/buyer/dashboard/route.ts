import { buyerDashboardSavedListings } from '@/lib/buyer-dashboard-saved-listings'
import { recentBuyerDashboardOrders } from '@/lib/buyer-dashboard-orders'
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
      recentBuyerDashboardOrders(userId),
      db.wishlists.count({ where: { buyerId: userId } }),
      buyerDashboardSavedListings(userId),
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
      recentActivity.push({ type: 'order', text: `Order ${o.orderNumber} placed`, time: o.date })
    }
    for (const w of wishlistItems.slice(0, 3)) {
      recentActivity.push({ type: 'wishlist', text: w.name?`Added ${w.name} to wishlist`:'Saved a listing', time: w.createdAt })
    }
    recentActivity.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())

    return NextResponse.json({
      success: true,
      data: {
        ...finances,
        stats: { ...finances.stats, wishlistCount },
        recentOrders,
        favoriteSuppliers,
        savedListingPreviews:wishlistItems,
        // The older tile accepts one non-null price. Never turn a range, no stock or an unavailable currency into a scalar.
        wishlistItems:wishlistItems.flatMap(w=>w.published&&w.purchaseTerms?.available&&w.purchaseTerms.min!=null&&w.purchaseTerms.min===w.purchaseTerms.max?
          [{id:w.id,productId:w.productId,name:w.name,price:w.purchaseTerms.min,moq:w.moq,supplier:w.supplier,thumbnailUrl:w.thumbnailUrl,unit:w.unit,bundleSize:w.bundleSize}]:[]),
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