import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'

import { parseAddressSnapshot } from '@/lib/addresses'
import { overallOrderStatus } from '@/lib/order-overall-status'

// GET /api/orders/my-orders — List the authenticated buyer's orders
export async function GET(request: NextRequest) {
  try {
    const authResult = await requireUserType(request, ['buyer'])
    if (!authResult.authenticated || !authResult.user) {
      return NextResponse.json({ error: authResult.error || 'Authentication required' }, { status: 401 })
    }

    const buyerId = authResult.user.id
    const searchParams = request.nextUrl.searchParams
    const status = searchParams.get('status')
    const search = searchParams.get('search')

    const orders = await db.orders.findMany({
      where: { buyerId },
      include: {
        shippingAddress: true,
        subOrders: true,
      },
      orderBy: { placedAt: 'desc' },
    })

    // subOrders.supplierId is a plain scalar — batch-resolve supplier names
    const supplierIds = Array.from(
      new Set(orders.flatMap(o => o.subOrders.map(so => so.supplierId)))
    )
    const suppliers = supplierIds.length
      ? await db.supplierProfiles.findMany({
          where: { id: { in: supplierIds } },
          select: { id: true, companyName: true },
        })
      : []
    const supplierNameById = new Map(suppliers.map(s => [s.id, s.companyName]))

    let data = orders.map(order => {
      // Recorded shipment address is history, not the buyer's mutable address
      // book. A legacy row without a snapshot may show the current reference
      // only when it remains available, explicitly marked unverified.
      const snapshot = parseAddressSnapshot(order.shippingAddressSnapshot)
      const stringOrNull = (value: unknown) => typeof value === 'string' && value.length ? value : null
      const recorded = snapshot ? {
        label: stringOrNull(snapshot.label),
        address_line1: stringOrNull(snapshot.addressLine1),
        city: stringOrNull(snapshot.city),
      } : null
      const original = recorded && Object.values(recorded).some(Boolean) ? recorded : null
      const live = !order.shippingAddressSnapshot ? order.shippingAddress : null
      const shippingAddress = original ? { ...original, from_snapshot: true } : live ? {
        label: live.label, address_line1: live.addressLine1, city: live.city, from_snapshot: false,
      } : null
      return ({
        id: order.id,
        order_number: order.orderNumber,
        total_amount: order.totalAmount,
        payment_status: order.paymentStatus,
        status: overallOrderStatus(order.subOrders.map(so=>so.status)),
        placed_at: order.placedAt.toISOString(),
        updated_at: order.createdAt.toISOString(),
        shipping_address: shippingAddress,
        shipping_address_evidence: original ? 'order_snapshot' : live ? 'live_unverified' : 'not_recorded',
        sub_orders: order.subOrders.map(so => ({
          id: so.id,
          status: so.status,
          supplier: {
            company_name: supplierNameById.get(so.supplierId) || 'Supplier',
          },
        })),
      })
    })

    if (status && status !== 'all') {
      data = data.filter(o => o.status === status || (status==='processing' && ['pending','confirmed','packed'].includes(o.status)))
    }

    if (search) {
      const q = search.toLowerCase()
      data = data.filter(
        o =>
          o.order_number.toLowerCase().includes(q) ||
          o.sub_orders.some(s => s.supplier.company_name.toLowerCase().includes(q))
      )
    }

    return NextResponse.json({
      success: true,
      data,
      total: data.length,
    })
  } catch (error) {
    console.error('My orders API error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
