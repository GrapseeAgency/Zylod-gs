import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'

export async function GET(request: NextRequest) {
  // t216: supplier-scoped money data. A buyer hitting this endpoint must get
  // an explicit 403 — never a zero-shaped payload that reads like revenue.
  const auth = await requireUserType(request, ['supplier'])
  if (!auth.authenticated || !auth.user) {
    // auth.user present + !authenticated = role denial (403); no user = no session (401)
    return NextResponse.json({ error: auth.error || 'Supplier account required' }, { status: auth.user ? 403 : 401 })
  }

  try {
    const userId = auth.user.id

    // 🐞 Task 73: subOrders.supplierId and escrowAccounts.supplierId store
    // supplierProfiles.id — filtering them by users.id (the OLD code) matched
    // NOTHING: grossGMV, monthly sales and pendingEscrow all read zero for
    // every seller. Resolve the caller's real profile id first.
    const profile = await db.supplierProfiles.findUnique({
      where: { userId },
      select: { id: true },
    })
    const supplierId = profile?.id ?? 'none'

    // Gross GMV from supplier subOrders
    const salesAgg = await db.subOrders.aggregate({
      where: { supplierId, status: { not: 'cancelled' } },
      _sum: { subtotal: true, shippingCost: true },
      _count: { id: true },
    })

    const grossGMV = (salesAgg._sum.subtotal || 0) + (salesAgg._sum.shippingCost || 0)
    const totalOrders = salesAgg._count.id || 0

    // No approved recorded commission rail yet. Report actual credited proceeds, not GMV less a guessed fee.
    const platformCommission = 0

    // Available for payout (wallet balance minus the seller's own pending
    // withdrawal requests — Task 107: requests HOLD their amount until an
    // admin decides, so the same ৳ can never be double-spent)
    const wallet = await db.wallets.findFirst({ where: { userId } })
    const openPayouts = profile
      ? await db.sellerPayouts.findMany({
          where: { supplierId: profile.id, status: { in: ['pending', 'processing'] } },
          select: { amount: true },
        })
      : []
    const onHold = openPayouts.reduce((s, r) => s + r.amount, 0)
    const availablePayout = Math.max(0, (wallet?.balance || 0) - onHold)

    // Escrow currently in transit
    const escrowAgg = await db.escrowAccounts.aggregate({
      where: { supplierId, status: 'held' },
      _sum: { amount: true },
    })

    // Task 73: money ACTUALLY paid out — the Task 72 payout ledger rows.
    const releasedAgg = await db.walletTransactions.aggregate({
      where: { wallet: { userId }, type: 'payout' },
      _sum: { amount: true },
    })

    const payoutAgg = await db.sellerPayouts.aggregate({ where:{supplierId,status:'completed'}, _sum:{amount:true} })
    const netEarnings = releasedAgg._sum.amount || 0

    // Recent non-cancelled booked shipments, not receipts or fulfillment.
    const subOrders = await db.subOrders.findMany({
      where: { supplierId, status: { not: 'cancelled' } },
      select: { id:true,subtotal: true, shippingCost: true, createdAt: true,status:true,order:{select:{paymentStatus:true,orderNumber:true}} },
      orderBy: [{ createdAt: 'desc' },{id:'desc'}],
      take: 10,
    })

    return NextResponse.json({
      success: true,
      data: {
        grossGMV,
        bookedGrossBDT:grossGMV,
        bookedShipmentCount:totalOrders,
        netEarnings,
        platformCommission,
        availablePayout,
        onHoldForPayouts: onHold,
        pendingEscrow: escrowAgg._sum.amount || 0,
        totalPaidOut: payoutAgg._sum.amount || 0,
        totalOrders,
        commissionRate: 'Not recorded',
        commissionStatus: 'not_recorded',
        releasedToWallet: netEarnings,
        currency: 'BDT',
        metricNotes:["Booked non-cancelled shipment goods and quoted freight, including unpaid and returned shipments; not receipts or net revenue.","Wallet releases and operator-recorded payout evidence are separate, no approved commission rate recorded."],
        recentSales: subOrders.map((s) => ({
          shipmentId:s.id,orderNumber:s.order.orderNumber,status:s.status,paymentStatus:s.order.paymentStatus,
          total: s.subtotal + (s.shippingCost || 0),
          date: s.createdAt.toISOString(),
        })),
      },
    })
  } catch (error) {
    console.error('Earnings GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
