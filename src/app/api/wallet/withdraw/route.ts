import {fileWithdrawalRequest} from '@/lib/withdrawal-request-http'
import { accountWithdrawalHolds } from '@/lib/account-wallet-holds'
import { withdrawalProjection } from '@/lib/account-withdrawal-availability'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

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
export const POST=(request:NextRequest)=>fileWithdrawalRequest(request,'supplier',false)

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
