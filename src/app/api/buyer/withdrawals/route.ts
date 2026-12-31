import {readReviewedWalletAmount} from '@/lib/reviewed-wallet-amount'
import { accountWithdrawalHolds } from '@/lib/account-wallet-holds'
import { withdrawalProjection, reviewedWithdrawalFunds, WithdrawalFundsConflict } from '@/lib/account-withdrawal-availability'
import { PayoutConflict } from '@/lib/payouts'
import { maskAccount } from '@/lib/financial-audit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { buyerWithdrawSchema, normalizePayoutMethod } from '@/lib/payouts'

/**
 * Task 119: THE BUYER WITHDRAWAL RAIL — the OUT half of the buyer wallet.
 * Task 118 made buyer top-ups verified real money; Task 119 closes the
 * one-way door: a buyer can now request money OUT under the exact same
 * doctrine the seller rail has run since Task 107 (and the buyer rail is
 * intentionally a SEPARATE queue — sellers settle from earnings, buyers
 * from sourcing funds; the admin console keeps them on separate rails):
 *
 *   POST → a PENDING buyerPayouts row that HOLDS the amount (available =
 *   wallet balance − the buyer's own pending/processing requests). The
 *   wallet is NOT touched here. Only POST /api/admin/buyer-payouts/[id]
 *   (complete | reject) moves or frees money.
 *
 * POST mandate order (house contract):
 *   1) requireUserType(['buyer']) → 401 FIRST (suppliers have their own
 *      rail: POST /api/wallet/withdraw — this route is buyer-only).
 *   2) rate limit 10/min 'buyer-withdraw'.
 *   3) Zod strict via buyerWithdrawSchema (amount ≥ ৳50, method enum,
 *      accountNumber ≥ 6, holderName required).
 *   4) Wallet must exist (404 — a buyer with no wallet has nothing to
 *      withdraw; we never auto-create a wallet on a money-OUT path).
 *   5) Holds math against the buyer's OWN pending/processing rows — the
 *      same ৳ can never be double-requested while a payout awaits
 *      verification. Over-request → 400 with the real numbers spelled out.
 *   6) ONE create: buyerPayouts {status:'pending', destination verbatim}
 *      + auditLogs 'buyer_payout_requested'.
 *   7) AFTER commit, fire-and-forget 'wallet:withdrawal-requested' to
 *      every admin room (tapAllAdmins semantics via direct enumeration).
 *
 * GET — the caller's OWN rail view: balance, onHold, available, and their
 * withdrawal history (pending-first, newest first, take 100). Suppliers
 * hitting this route get 401 (requireUserType) — their rail is
 * GET /api/wallet/withdraw.
 */

export async function POST(request: NextRequest) {
  // 1) Buyer auth first — 401 before anything else.
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  // 2) Rate limit second (mandated order).
  const rl = checkRateLimit(request, 'buyer-withdraw', 10, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    // 3) Zod strict — verbatim issue on failure.
    const parsed = buyerWithdrawSchema.safeParse(await readReviewedWalletAmount(request).catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid request body' },
        { status: 400 }
      )
    }
    const d = parsed.data

    // 4) A buyer with no wallet has nothing to withdraw — no auto-create
    // on a money-OUT path.
    const userId = auth.user.id
    const { payout, available, onHold } = await db.$transaction(async tx => {
    const wallet = await tx.wallets.findFirst({ where: { userId } })
    if (!wallet) {
      throw new PayoutConflict('No wallet found for this account',404)
    }

    // 5) Holds math — the request-time hold, honestly computed.
    const {onHold,available}=await reviewedWithdrawalFunds(tx,userId,wallet)
    if (d.amount > available) {
      throw new PayoutConflict('Withdrawal exceeds available balance after existing holds',400)
    }

    // 6) The pending request itself — wallet untouched.
    const destination = `${d.method}${d.bankName ? ` · ${d.bankName}` : ''} · ${d.accountNumber} · ${d.holderName}`
    const payout = await tx.buyerPayouts.create({
      data: {
        userId: userId,
        amount: d.amount,
        method: normalizePayoutMethod(d.method),
        status: 'pending',
        destination,
      },
    })

    await tx.auditLogs.create({
      data: {
        actorId: userId,
        action: 'buyer_payout_requested',
        entityType: 'buyerPayouts',
        entityId: payout.id,
        metadata: JSON.stringify({ amount: d.amount, method: payout.method, destinationLast4: maskAccount(d.accountNumber) }),
      },
    })

    return { payout, available, onHold }
    })

    // 7) Live tap on every admin's own room (fire-and-forget).
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    void Promise.allSettled(
      admins.map((admin) =>
        broadcastToRoom(`admin:${admin.id}`, 'wallet:withdrawal-requested', {
          payoutId: payout.id,
          amount: payout.amount,
          method: payout.method,
        })
      )
    )

    return NextResponse.json(
      {
        success: true,
        message: `Withdrawal request for ৳${d.amount.toLocaleString()} submitted — an admin verifies it before any money leaves.`,
        data: {
          payoutId: payout.id,
          amount: payout.amount,
          status: payout.status,
          onHoldAfter: (Math.round(onHold*100)+Math.round(payout.amount*100))/100,
          availableAfter: (Math.round(available*100)-Math.round(payout.amount*100))/100,
        },
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof WithdrawalFundsConflict) return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    if (error instanceof PayoutConflict) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Buyer withdrawal request error:', error)
    return NextResponse.json({ error: 'Failed to submit withdrawal request' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'buyer-withdraw-list', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const userId=auth.user.id
    const [funds, rows] = await Promise.all([
      db.$transaction(async tx=>withdrawalProjection(await tx.wallets.findUnique({where:{userId},select:{currency:true,balance:true}}),await accountWithdrawalHolds(tx,userId))),
      db.buyerPayouts.findMany({
        where: { userId: auth.user.id },
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
      }),
    ])
    return NextResponse.json({
      success: true,
      data: {
        ...funds,
        payouts: rows.map((r) => ({
          id: r.id,
          amount: r.amount,
          method: r.method,
          status: r.status,
          destination: r.destination,
          reference: r.reference,
          processedAt: r.processedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
      },
    })
  } catch (error) {
    console.error('Buyer withdrawal list error:', error)
    return NextResponse.json({ error: 'Failed to load withdrawal requests' }, { status: 500 })
  }
}
