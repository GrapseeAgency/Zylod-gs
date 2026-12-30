import { NextRequest, NextResponse } from 'next/server'
import { supplierCustomerBookings } from '@/lib/supplier-customer-bookings'
import { positivePageParam } from '@/lib/procurement-history-page'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

/**
 * GET /api/supplier/customers — REAL customer insights for the signed-in
 * supplier, derived ONLY from the supplier's own subOrders joined to their
 * parent orders' buyers.
 *
 * A buyer becomes "my customer" by ordering MY products: every non-cancelled,
 * non-returned subOrder contributes its (post-discount) subtotal as the
 * booked merchandise amount. No demographics, retention curves or "loyalty
 * scores" are invented — the platform has no such tracking yet, so the
 * summary only aggregates what actually happened.
 *
 * Real subOrder statuses: pending | confirmed | packed | shipped |
 * delivered | cancelled | returned.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-customers', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const q=request.nextUrl.searchParams
    const data=await supplierCustomerBookings(profile.id,positivePageParam(q.get('page'),1,10_000_000),positivePageParam(q.get('limit'),100,100))
    return NextResponse.json({success:true,data})
  } catch (error) {
    console.error('Supplier customers GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
