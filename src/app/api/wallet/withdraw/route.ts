import {readReviewedWalletAmount} from '@/lib/reviewed-wallet-amount'
import { accountWithdrawalHolds } from '@/lib/account-wallet-holds'
import { withdrawalProjection, reviewedWithdrawalFunds, WithdrawalFundsConflict } from '@/lib/account-withdrawal-availability'
import { PayoutConflict } from '@/lib/payouts'
import { maskAccount } from '@/lib/financial-audit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { normalizePayoutMethod, withdrawSchema } from '@/lib/payouts'

/**
 * Task 107: THE PAYOUT RAIL (seller side) — withdrawal requests under the
 * payment-doctrine rule the platform already runs for buyer payments: money
 * only leaves the ledger through VERIFICATION.
 *
 * The old flow debited the wallet the instant a request arrived and marked
 * the transaction 'processing' with nothing anywhere to complete or reject
 * it — money vanished from the balance with no settlement and no refund
 * path. Now a request creates a PENDING sellerPayouts row (the queue the
 * admin works from) and the wallet is untouched until an admin completes
 * the payout. The requested amount is HELD honestly: available balance =
 * wallet balance − the seller's own pending/processing requests, so the
 * same ৳ can never be double-requested while a payout awaits verification.
 */

/** Holds = this supplier's payouts awaiting a decision. */
export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'wallet-withdraw', 10, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }
    const parsed = withdrawSchema.safeParse(await readReviewedWalletAmount(request).catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid request body' },
        { status: 400 }
      )
    }
    const d = parsed.data

    const userId = auth.user.id
    const { payout, available, onHold } = await db.$transaction(async tx => {
    const wallet = await tx.wallets.findFirst({ where: { userId } })
    if (!wallet) {
      throw new PayoutConflict('No wallet found for this account',404)
    }
    const {onHold,available}=await reviewedWithdrawalFunds(tx,userId,wallet)
    if (d.amount > available) {
      throw new PayoutConflict('Withdrawal exceeds available balance after existing holds',400)
    }

    const destination = `${d.method}${d.bankName ? ` · ${d.bankName}` : ''} · ${d.accountNumber} · ${d.holderName}`
    const payout = await tx.sellerPayouts.create({
      data: {
        supplierId: profile.id,
        amount: d.amount,
        method: normalizePayoutMethod(d.method),
        status: 'pending',
        destination,
      },
    })

    await tx.auditLogs.create({
      data: {
        actorId: userId,
        action: 'payout_requested',
        entityType: 'sellerPayouts',
        entityId: payout.id,
        metadata: JSON.stringify({ amount: d.amount, method: payout.method, destinationLast4: maskAccount(d.accountNumber) }),
      },
    })

    return { payout, available, onHold }
    })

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
    console.error('Withdrawal request error:', error)
    return NextResponse.json({ error: 'Failed to submit withdrawal request' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'wallet-withdraw-list', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }
    const userId=auth.user.id
    const [funds, rows] = await Promise.all([
      db.$transaction(async tx=>withdrawalProjection(await tx.wallets.findUnique({where:{userId},select:{currency:true,balance:true}}),await accountWithdrawalHolds(tx,userId))),
      db.sellerPayouts.findMany({
        where: { supplierId: profile.id },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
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
    console.error('Withdrawal list error:', error)
    return NextResponse.json({ error: 'Failed to load withdrawal requests' }, { status: 500 })
  }
}
