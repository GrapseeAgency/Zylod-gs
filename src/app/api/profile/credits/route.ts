import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

/**
 * GET /api/profile/credits — Real wallet/credits balance and transaction history.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    // Profile/credit history is a read. Explicit wallet initialization and
    // the existing credit write rails remain the only relevant creation paths.
    const wallet = await db.wallets.findUnique({
      where: { userId },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
      },
    })

    if (!wallet) {
      // No wallet row or ledger history is recorded yet. Preserve the
      // existing zero-BDT response without a write or initialization race.
      return NextResponse.json({ success: true, data: {
        balance: 0, totalEarned: 0, totalUsed: 0, currency: 'BDT', history: [],
      } })
    }

    const totalEarned = wallet.transactions
      .filter((t) => t.type === 'credit' || t.amount > 0)
      .reduce((sum, t) => sum + Math.abs(t.amount), 0)

    const totalUsed = wallet.transactions
      .filter((t) => t.type === 'debit' || t.amount < 0)
      .reduce((sum, t) => sum + Math.abs(t.amount), 0)

    const history = wallet.transactions.map((t) => ({
      id: t.id,
      date: t.createdAt.toISOString().slice(0, 10),
      description: t.description || (t.type === 'credit' ? 'Wallet Top-up' : 'Order Payment'),
      amount: t.amount,
      type: t.type,
      balance: t.balanceAfter,
    }))

    return NextResponse.json({
      success: true,
      data: {
        balance: wallet.balance,
        totalEarned,
        totalUsed,
        currency: 'BDT',
        history,
      },
    })
  } catch (error) {
    console.error('Credits GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}