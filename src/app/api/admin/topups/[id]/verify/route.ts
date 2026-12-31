import { postBdtCredit, WalletFundingConflict } from '@/lib/payments/bdt-wallet-credit'
import { PaymentConflict, assertNotCreditedAsOrder, validAmount } from '@/lib/order-payments'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'

/**
 * POST /api/admin/topups/[id]/verify — the admin decision on a manual wallet
 * top-up claim (Task 118). The ONLY route in the platform that can flip a
 * manual claim from 'pending' to 'credited' — and with it, the only place a
 * manual claim moves money. This is the wallet half of the Task 56 doctrine:
 * the buyer's claim creates a PENDING row and nothing else; an admin who has
 * confirmed the money actually arrived flips it, inside ONE transaction:
 *
 *   verify →
 *     - walletTopups {status:'credited', creditedAt, gatewayTrxId=reference,
 *       claimDetails gains the verification annex}
 *     - wallets row found-or-created, balance += amount (inside the tx)
 *     - walletTransactions deposit row with the REAL balanceAfter
 *   reject →
 *     - walletTopups {status:'rejected', claimDetails gains the annex}
 *     - NO wallet mutation, NO ledger row — honestly nothing moved.
 *
 * Mandate order (house contract):
 *   1) requireUserType(['admin']) → 401 FIRST.
 *   2) rate limit 20/min 'admin-topup-verify'.
 *   3) topup findUnique (with user) → 404 'Top-up not found' when absent.
 *   4) Zod STRICT: { action: 'verify' | 'reject', note?: ≤300 }.
 *   5) Guard: topup.status must be 'pending' else 409
 *      `Top-up already <status>` (verbatim real status).
 *   6) ONE transaction (as above) + auditLogs 'wallet_topup_verified' |
 *      'wallet_topup_rejected' with the real before/after (topup status AND
 *      wallet balance) and actorType 'admin'.
 *   7) AFTER commit, fire-and-forget 'wallet:topup-verified' /
 *      'wallet:topup-rejected' to every admin's own admin:<adminUserId>
 *      room, and a REAL notifications row for the claimant either way.
 *
 * Response 200 { topupId, status, newBalance? } — newBalance present on
 * verify so the UI can state the credited balance without a second read.
 */

const RATE_LIMIT = { limit: 20, windowMs: 60_000 }

const verifySchema = z
  .object({
    action: z.enum(['verify', 'reject']),
    note: z.string().trim().max(300).optional(),
  })
  .strict()

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 1) Admin auth first — 401 before anything else.
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }

  // 2) Rate limit second (mandated order).
  const rl = checkRateLimit(request, 'admin-topup-verify', RATE_LIMIT.limit, RATE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    const topup = await db.walletTopups.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            buyerProfile: { select: { fullName: true, businessName: true } },
            supplierProfile: { select: { companyName: true } },
          },
        },
      },
    })
    if (!topup) {
      return NextResponse.json({ error: 'Top-up not found' }, { status: 404 })
    }

    // 4) Zod strict — verbatim issue on failure.
    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }
    const parsed = verifySchema.safeParse(rawBody)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return NextResponse.json(
        { error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request body' },
        { status: 400 }
      )
    }
    const { action, note } = parsed.data
    const verifying = action === 'verify'

    // 5) Only a pending claim can be decided. Gateway sessions that are
    // already credited/failed/cancelled by their callbacks stay immutable —
    // no admin can double-credit a wallet.
    if (topup.sessionId) return NextResponse.json({error:'Gateway payment sessions must be verified by the provider callback, not a manual claim review'},{status:409})
    if (topup.status !== 'pending') {
      return NextResponse.json({ error: `Top-up already ${topup.status}` }, { status: 409 })
    }

    // Merge the verification annex into claimDetails WITHOUT breaking JSON
    // parseability (same policy as payments.gatewayResponse).
    const previous =
      topup.claimDetails && typeof topup.claimDetails === 'object' && !Array.isArray(topup.claimDetails)
        ? (topup.claimDetails as Record<string, unknown>)
        : {}
    const mergedClaimDetails = {
      ...previous,
      verification: {
        action,
        actorType: 'admin',
        actorId: auth.user.id,
        note: note ?? null,
        at: new Date().toISOString(),
      },
    }

    // 6) ONE transaction: topup flip (+ wallet credit + ledger row on verify) + audit.
    let newBalance: number | null = null
    await db.$transaction(async (tx) => {
      let balanceBefore:number
      if (verifying) {
        if(!validAmount(topup.amount)) throw new PaymentConflict('Invalid topup amount',422)
        await assertNotCreditedAsOrder(tx,topup.reference)
      }
      const moved = await tx.walletTopups.updateMany({where:{id:topup.id,userId:topup.userId,currency:topup.currency,amount:topup.amount,status:'pending'},data:{status:verifying?'credited':'rejected',creditedAt:verifying?new Date():null,gatewayTrxId:verifying?topup.reference:topup.gatewayTrxId,claimDetails:mergedClaimDetails}})
      if(moved.count!==1) throw new PaymentConflict('Topup already decided; no further credit recorded')
      if (verifying) {
        const posted=await postBdtCredit(tx,topup)
        newBalance=posted.balanceAfter
        balanceBefore=posted.balanceBefore
        await tx.walletTransactions.create({
          data: {
            walletId: posted.walletId,
            type: 'deposit', postingCurrency:'BDT',
            amount: topup.amount,
            balanceAfter: posted.balanceAfter,
            description: `Wallet top-up verified (${topup.provider} · ${topup.reference})`,
            relatedEntityId: topup.id,
          },
        })
      } else {
        const account=await tx.wallets.findUnique({where:{userId:topup.userId},select:{balance:true}})
        balanceBefore=account?.balance??0
      }
      await tx.auditLogs.create({
        data: {
          actorId: auth.user!.id,
          action: verifying ? 'wallet_topup_verified' : 'wallet_topup_rejected',
          entityType: 'walletTopups',
          entityId: topup.id,
          metadata: JSON.stringify({
            actorType: 'admin',
            amount: topup.amount,
            currency: topup.currency,
            provider: topup.provider,
            reference: topup.reference,
            before: { topupStatus: topup.status, walletBalance: balanceBefore },
            after: {
              topupStatus: verifying ? 'credited' : 'rejected',
              walletBalance: verifying ? newBalance : balanceBefore,
            },
          }),
        },
      })

      const claimAmount=(topup.currency==='BDT'?'৳':(topup.currency || 'Unrecorded currency')+' ')+topup.amount.toLocaleString()
      await tx.notifications.create({
        data: {
          userId: topup.userId,
          type: 'payment',
          title: verifying ? 'Wallet top-up verified' : 'Wallet top-up claim rejected',
          body: verifying
            ? `Your ${claimAmount} top-up (ref ${topup.reference}) was verified. New balance: ৳${(newBalance ?? 0).toLocaleString()}.`
            : `Your ${claimAmount} top-up claim (ref ${topup.reference}) was rejected. ${note ?? 'No reason recorded.'} Your balance was not changed.`,
          relatedEntityId: topup.id,
        },
      })

    })

    // The real claimant notification committed with the decision. Broadcast only after it commits.
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    const payload = {
      topupId: topup.id,
      userId: topup.userId,
      amount: topup.amount,
      currency: topup.currency,
      provider: topup.provider,
      reference: topup.reference,
      status: verifying ? 'credited' : 'rejected',
      newBalance,
    }
    void Promise.allSettled(
      admins.map((admin) =>
        broadcastToRoom(`admin:${admin.id}`, verifying ? 'wallet:topup-verified' : 'wallet:topup-rejected', payload)
      )
    )

    return NextResponse.json({
      success: true,
      data: {
        topupId: topup.id,
        status: verifying ? 'credited' : 'rejected',
        amount: topup.amount,
        currency: topup.currency,
        newBalance,
      },
    })
  } catch (error) {
    if(error instanceof WalletFundingConflict) return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    if(error instanceof PaymentConflict) return NextResponse.json({error:error.message},{status:error.status})
    console.error('Admin top-up decision could not be recorded.')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
