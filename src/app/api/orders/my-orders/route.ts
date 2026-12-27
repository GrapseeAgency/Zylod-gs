import type { Prisma } from '@prisma/client'
import { buyerOrderHistoryPage, buyerOrderPageRequested, buyerOrderSearch } from '@/lib/buyer-order-history-page'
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
    const search = buyerOrderSearch(searchParams)
    const orderId = searchParams.get('orderId') || undefined
    const paged = buyerOrderPageRequested(searchParams)

    async function read(tx: Prisma.TransactionClient) {
      const window = paged ? await buyerOrderHistoryPage(tx, searchParams, buyerId) : null
      if (paged && !window) return NextResponse.json({ error: 'Order history position changed; start a new page.' }, { status: 400 })

      const rows = await tx.orders.findMany({
        where: { buyerId, ...(window ? { id: { in: window.ids } } : orderId ? { id: orderId } : {}) },
        include: {
          shippingAddress: true,
          subOrders: true,
        },
        orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
      })
      const byId = new Map(rows.map(row => [row.id, row]))
      const orders = window ? window.ids.flatMap(id => { const row = byId.get(id); return row ? [row] : [] }) : rows

      // subOrders.supplierId is a plain scalar — batch-resolve supplier names
      const supplierIds = Array.from(
        new Set(orders.flatMap(o => o.subOrders.map(so => so.supplierId)))
      )
      const suppliers = supplierIds.length
        ? await tx.supplierProfiles.findMany({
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

      if (!paged && status && status !== 'all') {
        data = data.filter(o => o.status === status || (status==='processing' && ['pending','confirmed','packed'].includes(o.status)))
      }

      if (!paged && search) {
        const q = search.toLowerCase()
        data = data.filter(
          o =>
            o.id === search || o.order_number.toLowerCase().includes(q) ||
            o.sub_orders.some(s => s.supplier.company_name.toLowerCase().includes(q))
        )
      }

      return NextResponse.json({
        success: true,
        data,
        total: window?.pagination.total ?? data.length,
        ...(window ? { pagination: window.pagination } : {}),
      })
    }
    // Only explicit pages use a read transaction; the no-limit legacy/native
    // path retains its entire existing result and avoids a new large tx.
    return paged ? await db.$transaction(read) : await read(db)
  } catch (error) {
    console.error('My orders API error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
