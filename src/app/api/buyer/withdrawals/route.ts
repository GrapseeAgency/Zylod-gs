import {fileWithdrawalRequest} from '@/lib/withdrawal-request-http'
import { accountWithdrawalHolds } from '@/lib/account-wallet-holds'
import { withdrawalProjection } from '@/lib/account-withdrawal-availability'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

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

export const POST=(request:NextRequest)=>fileWithdrawalRequest(request,'buyer',false)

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
