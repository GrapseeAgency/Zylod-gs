import { readBuyerWalletDebitEvidence } from '@/lib/buyer-wallet-debit-evidence'
import { originalPickingIdentity, recordedOrderPickingIndex } from '@/lib/order-picking-identity'
import { recordedOrderPurchaseBases, purchaseBasisForOrderItem } from '@/lib/order-restoration-basis'
import { readNegotiatedOrderSource } from '@/lib/rfq-order-provenance'
import { readOrderReconciliation } from '@/lib/order-financials'
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { parseAddressSnapshot } from '@/lib/addresses'

type OrderWithIncludes = Prisma.ordersGetPayload<{
  include: {
    shippingAddress: true
    subOrders: {
      include: {
        items: {
          include: {
            product: { select: { id: true, name: true, thumbnailUrl: true, unit: true, slug: true } }
            variant: { select: { id: true, variantName: true, variantValue: true } }
          }
        }
        trackingHistory: { where: { status: { not: 'gps_ping' } }, orderBy: { trackedAt: 'desc' } }
      }
    }
    payments: { orderBy: { paidAt: 'desc' } }
  }
}>

/**
 * GET /api/orders/[id] — real order detail with sub-orders, items, payment, shipping address
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const actor=auth.user
    // Read the displayed payment and its matched debit from one committed snapshot.
    const {order,debitEvidence}=await db.$transaction(async tx=>{
      const order = await tx.orders.findUnique({
      where: { id },
      include: {
        shippingAddress: true,
        subOrders: {
          orderBy: { createdAt: 'asc' },
          include: {
            items: {
              include: {
                product: { select: { id: true, name: true, thumbnailUrl: true, unit: true, slug: true } },
                variant: { select: { id: true, variantName: true, variantValue: true } },
              },
            },
            trackingHistory: {
              where: { status: { not: 'gps_ping' } },
              orderBy: { trackedAt: 'desc' },
            },
          },
        },
        payments: { orderBy: { paidAt: 'desc' } },
      },
      }) as OrderWithIncludes | null
      const debitEvidence=order && actor.userType==='buyer' && actor.id===order.buyerId
        ? await readBuyerWalletDebitEvidence(tx,order.id,order.buyerId,order.payments) : null
      return {order,debitEvidence}
    })

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    // Ensure only the owner (or a supplier involved) can view.
    // 🐞 Task 72 fix: this check used to compare subOrders.supplierId (a
    // supplierProfiles.id) against auth.user.id (a users.id) — two different
    // id spaces, so a participating supplier ALWAYS got 403 on their own
    // orders. Resolve the caller's real profile id and compare like-for-like;
    // admins keep their override path.
    let isParticipatingSupplier = false
    let sellerScope: string | null = null
    if (auth.user.userType === 'supplier') {
      const profile = await db.supplierProfiles.findUnique({
        where: { userId: auth.user.id },
        select: { id: true },
      })
      isParticipatingSupplier = Boolean(profile && order.subOrders.some((so) => so.supplierId === profile.id))
      if (isParticipatingSupplier && profile && order.buyerId !== auth.user.id) sellerScope = profile.id
    }
    if (order.buyerId !== auth.user.id && !isParticipatingSupplier && auth.user.userType !== 'admin') {
      return NextResponse.json({ error: 'Not authorized to view this order' }, { status: 403 })
    }

    // Resolve supplier names for each sub-order
    const visible = sellerScope ? order.subOrders.filter(so=>so.supplierId===sellerScope) : order.subOrders
    const supplierIds = [...new Set(visible.map(so => so.supplierId))]
    const suppliers = supplierIds.length
      ? await db.supplierProfiles.findMany({
          where: { id: { in: supplierIds } },
          select: { id: true, companyName: true, ratingAvg: true, ratingCount: true },
        })
      : []
    const supplierMap = new Map(suppliers.map(s => [s.id, s]))

    const confirmed=await db.auditLogs.findMany({where:{action:'buyer_receipt_confirmed',entityType:'subOrders',entityId:{in:visible.map(s=>s.id)},actorId:order.buyerId},orderBy:[{createdAt:'asc'},{id:'asc'}],select:{entityId:true,createdAt:true}})
    const confirmedAt=new Map<string,string>()
    for(const row of confirmed)if(row.entityId&&!confirmedAt.has(row.entityId))confirmedAt.set(row.entityId,row.createdAt.toISOString())
    const financeReconciliation=await readOrderReconciliation(order.id,sellerScope)
    const holds=await db.escrowAccounts.findMany({where:{orderId:order.id,...(sellerScope?{supplierId:sellerScope}:{})},select:{supplierId:true,status:true}})
    const picking=recordedOrderPickingIndex(order.financialSnapshot)
    const bases = recordedOrderPurchaseBases(order.financialSnapshot)
    const data = {
      ...financeReconciliation,
      procurement:await readNegotiatedOrderSource(order,visible),
      id: order.id,
      orderNumber: order.orderNumber,
      buyerId: order.buyerId,
      totalAmount: sellerScope ? visible.filter(so=>so.status!=='cancelled').reduce((sum,so)=>sum+so.subtotal+(so.shippingCost??0),0) : order.totalAmount,
      // Task 100: the campaign stamp (name snapshot + the real ৳ it took
      // off) — order history survives promotion deletion.
      promotionName: sellerScope ? null : order.promotionName,
      promotionDiscount: sellerScope ? 0 : order.promotionDiscount,
      paymentStatus: order.paymentStatus,
      placedAt: order.placedAt.toISOString(),
      updatedAt: order.createdAt.toISOString(),
      // Task 87 — one address shape from two sources: the LIVE address book
      // row while it exists, else the immutable order-time snapshot (the FK
      // is SetNull — a deleted address must never erase shipping history).
      shippingAddress: !order.shippingAddressSnapshot && order.shippingAddress
        ? {
            id: order.shippingAddress.id,
            label: order.shippingAddress.label,
            addressLine1: order.shippingAddress.addressLine1,
            addressLine2: order.shippingAddress.addressLine2,
            city: order.shippingAddress.city,
            district: order.shippingAddress.district,
            upazila:order.shippingAddress.upazila,
            postalCode: order.shippingAddress.postalCode,
          }
        : (() => {
            const snap = parseAddressSnapshot(order.shippingAddressSnapshot)
            if (!snap) return null
            return {
              id: order.shippingAddressId ?? null,
              label: typeof snap.label === 'string' ? snap.label : null,
              addressLine1: typeof snap.addressLine1 === 'string' ? snap.addressLine1 : null,
              addressLine2: typeof snap.addressLine2 === 'string' ? snap.addressLine2 : null,
              city: typeof snap.city === 'string' ? snap.city : null,
              district: typeof snap.district === 'string' ? snap.district : null,
              upazila:typeof snap.upazila==='string'?snap.upazila:null,
              postalCode: typeof snap.postalCode === 'string' ? snap.postalCode : null,
              fromSnapshot: true,
            }
          })(),
      payments: sellerScope ? [] : order.payments.map(p => ({
        id: p.id,
        method: p.method,
        amount: p.amount,
        status: p.status,
        transactionId: p.transactionId,
        walletDebitEvidence: debitEvidence?.get(p.id) ?? null,
        paidAt: p.paidAt?.toISOString() || null,
      })),
      subOrders: visible.map(so => {
        const supplier = supplierMap.get(so.supplierId)
        return {
          id: so.id,
          orderId: so.orderId,
          supplierId: so.supplierId,
          supplier: supplier
            ? {
                companyName: supplier.companyName,
                slug: supplier.companyName.toLowerCase().replace(/\s+/g, '-'),
                ratingAvg: supplier.ratingAvg,
                ratingCount: supplier.ratingCount,
              }
            : null,
          subtotal: so.subtotal,
          shippingCost: so.shippingCost,
          status: so.status,
          receiptConfirmed: confirmedAt.has(so.id),
          receiptConfirmedAt: confirmedAt.get(so.id)??null,
          settlementReleased:holds.some(h=>h.supplierId===so.supplierId)&&holds.filter(h=>h.supplierId===so.supplierId).every(h=>h.status==='released'||h.status==='refunded'),
          shippingMethodName: so.shippingMethodName,
          trackingNumber: so.trackingNumber,
          estimatedDelivery: so.estimatedDelivery?.toISOString() || null,
          createdAt: so.createdAt.toISOString(),
          updatedAt: so.updatedAt.toISOString(),
          items: so.items.map(item => ({
            id: item.id,
            productId: item.productId,
            quantity: item.quantity,
            purchaseBasis: purchaseBasisForOrderItem(bases, item.id, item.quantity),
            pickingIdentity:originalPickingIdentity(picking,so,item),
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            product: item.product,
            variant: item.variant,
          })),
          tracking: so.trackingHistory.map(t => ({
            id: t.id,
            status: t.status,
            location: t.location,
            note: t.note,
            lat: t.lat,
            lng: t.lng,
            trackedAt: t.trackedAt.toISOString(),
          })),
        }
      }),
    }

    return NextResponse.json({ success: true, data }, {headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Order detail error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
