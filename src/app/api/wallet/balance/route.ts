import { pendingBuyerHold } from '@/lib/payouts'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    let wallet = await db.wallets.findFirst({ where: { userId } })
    if (!wallet) {
      wallet = await db.wallets.create({
        data: { userId, balance: 0, currency: 'BDT' },
      })
    }

    const profile = auth.user.userType === 'supplier' ? await db.supplierProfiles.findUnique({where:{userId},select:{id:true}}) : null
    const scope = profile ? {supplierId:profile.id} : {buyerId:userId}
    const held = profile ? (await db.sellerPayouts.aggregate({where:{supplierId:profile.id,status:{in:['pending','processing']}},_sum:{amount:true}}))._sum.amount??0 : await pendingBuyerHold(db,userId)
    // Escrow Breakdown
    const heldEscrow = await db.escrowAccounts.aggregate({
      where: { ...scope, status: 'held' },
      _sum: { amount: true },
    })

    const releasedEscrow = await db.escrowAccounts.aggregate({
      where: { ...scope, status: 'released' },
      _sum: { amount: true },
    })

    // Transaction breakdown
    const txAgg = await db.walletTransactions.groupBy({
      by: ['type'],
      where: { walletId: wallet.id },
      _sum: { amount: true },
      _count: { id: true },
    })

    let totalDeposits = 0
    let totalWithdrawals = 0
    let totalPayments = 0
    let totalRefunds = 0
    let totalCashback = 0
    let totalCredits = 0
    let totalPayouts = 0

    txAgg.forEach((item) => {
      const sum = item._sum.amount || 0
      if (item.type === 'deposit') totalDeposits = sum
      else if (item.type === 'withdrawal') totalWithdrawals = sum
      else if (item.type === 'payment') totalPayments = sum
      else if (item.type === 'refund') totalRefunds = sum
      else if (item.type === 'cashback') totalCashback = sum
      else if (item.type === 'credit') totalCredits = sum
      else if (item.type === 'payout') totalPayouts = sum
    })

    return NextResponse.json({
      success: true,
      data: {
        availableBalance: Math.max(0, Math.round((wallet.balance-held)*100)/100),
        ledgerBalance: wallet.balance,
        reservedForWithdrawal: held,
        currency: wallet.currency,
        heldInEscrow: heldEscrow._sum.amount || 0,
        releasedEscrow: releasedEscrow._sum.amount || 0,
        // Wire rows are SIGNED (payments/withdrawals negative, inflows
        // positive) — the summary mirrors that: inflow counts EVERY
        // money-in type (loyalty 'credit' redemptions, escrow 'payout'
        // releases included) and outflow is the magnitude of the money-out
        // types, so both stats render as positive magnitudes.
        totalInflow: totalDeposits + totalRefunds + totalCashback + totalCredits + totalPayouts,
        totalOutflow: -(totalWithdrawals + totalPayments),
        totalDeposits,
        totalWithdrawals,
        totalPayments,
        totalRefunds,
        totalCashback,
      },
    })
  } catch (error) {
    console.error('Balance GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
