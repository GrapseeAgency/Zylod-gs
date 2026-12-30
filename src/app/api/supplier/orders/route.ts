import { originalPickingIdentity, recordedOrderPickingIndex } from '@/lib/order-picking-identity'
import { recordedOrderPurchaseBases, purchaseBasisForOrderItem } from '@/lib/order-restoration-basis'
import { supplierOrderHistoryPage } from '@/lib/supplier-order-history'
import { orderPurchaseQuantitySummary } from '@/lib/order-purchase-quantity-summary'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'

/**
 * REAL supplier orders API.
 * Every order shown here comes from the `subOrders` table for the
 * authenticated supplier — zero hardcoded rows, zero fake buyers.
 * If the supplier has no orders, the API honestly returns an empty list.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Supplier authentication required' }, { status: 401 })
    }

    // Admin may inspect any supplier via ?supplierId=, suppliers only see their own
    let supplierId: string | undefined
    if (auth.user.userType === 'admin') {
      const requested = request.nextUrl.searchParams.get('supplierId')
      if (!requested) {
        return NextResponse.json({ error: 'supplierId query parameter is required for admin' }, { status: 400 })
      }
      supplierId = requested
    } else {
      const profile = await db.supplierProfiles.findFirst({
        where: { userId: auth.user.id },
        select: { id: true },
      })
      if (!profile) {
        return NextResponse.json({ error: 'No supplier profile found for this account' }, { status: 404 })
      }
      supplierId = profile.id
    }

    return await db.$transaction(async tx => {
      const window = await supplierOrderHistoryPage(tx, request.nextUrl.searchParams, supplierId!)
      if (!window) return NextResponse.json({ error: 'Shipment history position changed; start a new page.' }, { status: 400 })
      const rows = await tx.subOrders.findMany({
        where: { id: { in: window.ids }, supplierId },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              createdAt: true,
              paymentStatus: true,
              financialSnapshot: true,
              buyerId: true,
              buyer: {
                select: {
                  buyerProfile: { select: { fullName: true, businessName: true } },
                },
              },
            },
          },
          items: {
            include: {
              product: { select: { name: true, thumbnailUrl: true, unit: true } },
            },
          },
        },
      })
      const rowById = new Map(rows.map(row => [row.id, row]))
      const subOrders = window.ids.flatMap(id => { const row = rowById.get(id); return row ? [row] : [] })

      const orders = subOrders.map((sub) => {
        const picking=recordedOrderPickingIndex(sub.order.financialSnapshot)
        const bases = recordedOrderPurchaseBases(sub.order.financialSnapshot)
        const buyerName = sub.order.buyer?.buyerProfile?.fullName || 'Buyer'
        const buyerCompanyName = sub.order.buyer?.buyerProfile?.businessName || buyerName
        const items = sub.items.map(i => {
          const identity=originalPickingIdentity(picking,sub,i)
          const purchaseBasis=purchaseBasisForOrderItem(bases,i.id,i.quantity)
          return {
            id:i.id, pickingIdentity:identity, purchaseBasis,
            name:identity?.productName || i.product?.name || 'Product',
            imageUrl:i.product?.thumbnailUrl || null,
            quantity:i.quantity, price:i.totalPrice, unit:purchaseBasis?.unit??null,
          }
        })
        return {
          id: sub.id,
          // t229: the fulfillment APIs (GET/PATCH /api/supplier/orders/[id]) resolve
          // the PARENT order (`db.orders.findUnique({ where: { id } })`). Shipping
          // only the subOrder id here made every Accept/Pack/Ship/Deliver button
          // 404 — the exact seller→buyer→admin gap the owner flagged. The parent
          // id rides along and the UI now PATCHes/navigates with it.
          orderId: sub.orderId,
          orderNumber: sub.order.orderNumber,
          createdAt: sub.createdAt.toISOString(),
          status: sub.status,
          paymentStatus: sub.order.paymentStatus,
          buyerCompanyName,
          buyerName,
          // Legacy numeric compatibility only: not a meaningful mixed-unit total.
          moqPackCount: sub.items.reduce((sum, i) => sum + i.quantity, 0),
          purchaseQuantitySummary: orderPurchaseQuantitySummary(items),
          totalAmount: sub.subtotal,
          items,
        }
      })

      return NextResponse.json({ success: true, orders, pagination: window.pagination })
    })
  } catch (error) {
    console.error('Supplier orders GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
