import { recordExternalTransfer, validateExternalTransfer, TransferEvidenceConflict, shapeTransferEvidence } from '@/lib/outbound-transfers'
import { PayoutConflict, assertUniquePayoutReference } from '@/lib/payouts'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { payoutDecisionSchema, shapeAdminBuyerPayout } from '@/lib/payouts'

/**
 * PATCH /api/admin/buyer-payouts/[id] — the payout decision on the BUYER
 * withdrawal rail (Task 119). The buyer-side twin of PATCH
 * /api/admin/payouts/[id] (the seller rail, Task 107) with the same
 * iron rules:
 *
 *   COMPLETE → money leaves the ledger NOW, inside ONE transaction:
 *     wallet balance check (409 insufficient) → decrement →
 *     walletTransactions {type:'withdrawal', amount:-amount,
 *     balanceAfter} → buyerPayouts {completed, reference, processedAt}.
 *     A completed payout with NO transfer reference is an untraceable
 *     money claim — the schema refuses one (reference required).
 *   REJECT → frees the request-time hold without ever touching the wallet
 *     (nothing was debited at request time). buyerPayouts {failed,
 *     processedAt}.
 *   Both decisions are terminal: completed/failed can never be re-decided
 *   (409). Every decision is audit-logged (before/after balance on
 *   complete) and broadcast to every admin room; the buyer gets a REAL
 *   notifications row either way.
 */

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'admin-buyer-payout-verify', 20, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const { id } = await params
    const parsed = payoutDecisionSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid request body' },
        { status: 400 }
      )
    }
    const { action, reference, note, transferEvidence } = parsed.data

    const result = await db.$transaction(async (tx) => {
      const payout = await tx.buyerPayouts.findUnique({ where: { id } })
      if (!payout) return { notFound: true as const }
      if (payout.status === 'completed' || payout.status === 'failed') {
        return { decided: true as const, payout }
      }

      // Snapshot the wallet (if any) for the honest audit before/after.
      const walletNow = await tx.wallets.findFirst({ where: { userId: payout.userId } })
      const balanceBefore = walletNow?.balance ?? 0

      if (action === 'reject') {
        const changed = await tx.buyerPayouts.updateMany({
          where: { id, status: { in: ['pending', 'processing'] } },
          data: { status: 'failed', processedAt: new Date() },
        })
        if(changed.count !== 1) throw new PayoutConflict('Payout already decided')
        const updated = await tx.buyerPayouts.findUniqueOrThrow({where:{id}})
        await tx.auditLogs.create({data:{actorId:auth.user!.id,action:'buyer_payout_rejected',entityType:'buyerPayouts',entityId:updated.id,metadata:JSON.stringify({amount:updated.amount,method:updated.method,note:note??null})}})
        await tx.notifications.create({data:{userId:payout.userId,type:'payment',title:'Withdrawal request rejected',body:`Your ৳${payout.amount.toLocaleString()} request was rejected. The hold was freed, and your balance was not changed.`,relatedEntityId:payout.id}})
        return { payout: updated, balanceBefore, newBalance: null }
      }

      // action === 'complete' — money leaves the ledger NOW, inside this tx.
      if (!walletNow) return { noWallet: true as const, payout }
      if (walletNow.balance < payout.amount) {
        return { insufficient: true as const, payout }
      }
      if (!payout.destination?.trim() || payout.fee !== 0) throw new PayoutConflict('Missing beneficiary destination or unallocated payout fee; reconcile before posting')
      const settledAt = validateExternalTransfer(transferEvidence!, payout.amount, payout.createdAt)
      const referenceKey = await assertUniquePayoutReference(tx, reference!, payout.method)
      const evidence = await recordExternalTransfer(tx, {rail:'buyer_payout', ledgerEntryId:payout.id, beneficiaryUserId:payout.userId,
        amount:payout.amount, method:payout.method, reference:reference!, referenceKey, evidence:transferEvidence!, settledAt, actorId:auth.user!.id})
      const debited = await tx.wallets.updateMany({ where: { id: walletNow.id, balance: { gte: payout.amount } }, data: { balance: { decrement: payout.amount } } })
      if (debited.count !== 1) throw new PayoutConflict('Wallet balance changed; recheck available funds')
      const newBalance = (await tx.wallets.findUniqueOrThrow({where:{id:walletNow.id},select:{balance:true}})).balance
      await tx.walletTransactions.create({
        data: {
          walletId: walletNow.id,
          type: 'withdrawal',
          relatedEntityId: payout.id,
          amount: -payout.amount,
          balanceAfter: newBalance,
          description: `Withdrawal settled (${payout.method}) · ref ${reference}${note ? ` · ${note}` : ''}`,
        },
      })
      const changed = await tx.buyerPayouts.updateMany({
        where: { id, status: { in: ['pending', 'processing'] } },
        data: { status: 'completed', reference: reference ?? null, processedAt: new Date() },
      })
        if(changed.count !== 1) throw new PayoutConflict('Payout already decided')
        const updated = await tx.buyerPayouts.findUniqueOrThrow({where:{id}})
      await tx.auditLogs.create({data:{actorId:auth.user!.id,action:'buyer_payout_completed',entityType:'buyerPayouts',entityId:updated.id,metadata:JSON.stringify({amount:updated.amount,method:updated.method,reference:updated.reference,note:note??null,balanceAfter:newBalance,transferEvidenceId:evidence.id})}})
      await tx.notifications.create({data:{userId:payout.userId,type:'payment',title:'External withdrawal recorded',body:`Your ৳${payout.amount.toLocaleString()} withdrawal was recorded against transfer ref ${reference}. Verify against your statement.`,relatedEntityId:payout.id}})
      return { payout: updated, newBalance, balanceBefore, evidence }
    })

    if ('notFound' in result && result.notFound) {
      return NextResponse.json({ error: 'Payout not found' }, { status: 404 })
    }
    if ('decided' in result && result.decided) {
      return NextResponse.json(
        { error: `This payout was already decided (${result.payout.status}) — decisions are terminal` },
        { status: 409 }
      )
    }
    if ('noWallet' in result && result.noWallet) {
      return NextResponse.json({ error: 'The buyer has no wallet to debit' }, { status: 409 })
    }
    if ('insufficient' in result && result.insufficient) {
      return NextResponse.json(
        { error: `Wallet balance is below the payout amount — cannot settle ৳${result.payout.amount.toLocaleString()}` },
        { status: 409 }
      )
    }

    const payout = result.payout
    // Live tap on every admin's own room (fire-and-forget).
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    void Promise.allSettled(
      admins.map((admin) =>
        broadcastToRoom(`admin:${admin.id}`, 'payout:changed', {
          rail: 'buyer',
          action,
          id: payout.id,
          status: payout.status,
          amount: payout.amount,
        })
      )
    )

    return NextResponse.json({
      success: true,
      data: { ...shapeAdminBuyerPayout(payout), transferEvidence: shapeTransferEvidence("evidence" in result ? result.evidence : null) },
      message:
        action === 'complete'
          ? 'External withdrawal recorded — wallet debited against operator-attested evidence'
          : 'Withdrawal rejected — the hold is freed, no money moved',
    })
  } catch (error) {
    if (error instanceof PayoutConflict || error instanceof TransferEvidenceConflict) return NextResponse.json({error:error.message},{status:error.status})
    console.error('Admin buyer payout decision error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
