import { assertNotCreditedAsOrder, validAmount } from '@/lib/order-payments'
import { db } from '@/lib/db'

/**
 * Credit a wallet for a verified gateway top-up. Idempotent — the unique
 * `reference` on walletTopups guarantees a topup can never be credited twice
 * (callback retries, IPN + redirect double-fires, etc.).
 *
 * Returns true when this call performed the credit, false when the topup was
 * already credited or doesn't exist.
 */
export async function creditVerifiedTopup(params: {
  reference: string
  gatewayTrxId?: string
  providerDescription: string
}): Promise<boolean> {
  const { reference, gatewayTrxId, providerDescription } = params

  return db.$transaction(async (tx) => {
    const topup = await tx.walletTopups.findUnique({ where: { reference } })
    if (!topup) return false
    if (topup.status === 'credited') {
      if (!gatewayTrxId || topup.gatewayTrxId !== gatewayTrxId) throw new Error('Gateway reference conflicts with credited topup')
      return false
    }
    if (!gatewayTrxId?.trim()) throw new Error('Provider transfer reference is required')
    if (topup.status === 'rejected') throw new Error('Rejected claim requires finance reconciliation')
    if(!validAmount(topup.amount)) throw new Error('Invalid verified topup amount')
    await assertNotCreditedAsOrder(tx,gatewayTrxId)
    await assertNotCreditedAsOrder(tx,reference)
    const claimed = await tx.walletTopups.updateMany({ where: { reference, status: { in: ['pending', 'failed', 'cancelled'] } }, data: { status:'credited', gatewayTrxId, creditedAt:new Date() } })
    if(claimed.count !== 1) return false

    const wallet = await tx.wallets.upsert({where:{userId:topup.userId},update:{},create:{userId:topup.userId,balance:0,currency:'BDT'}})
    const credited = await tx.wallets.update({where:{id:wallet.id},data:{balance:{increment:topup.amount}}})
    const newBalance=credited.balance

    await tx.walletTransactions.create({
      data: {
        walletId: wallet.id,
        type: 'deposit',
        amount: topup.amount,
        balanceAfter: newBalance,
        description: providerDescription,
        relatedEntityId: gatewayTrxId || topup.reference,
      },
    })

    // Task 147: the ledger row proves the money moved; the audit row proves
    // WHO verified WHAT — the same standard the order webhook (t140) already
    // meets. Inside the transaction: evidence and credit commit together.
    await tx.auditLogs.create({
      data: {
        actorId: topup.userId,
        action: 'wallet_topup_credited',
        entityType: 'wallets',
        entityId: wallet.id,
        metadata: JSON.stringify({
          reference,
          gatewayTrxId: gatewayTrxId || null,
          amount: topup.amount,
          balanceBefore: wallet.balance,
          balanceAfter: newBalance,
          providerDescription,
        }),
      },
    })

    return true
  })
}

/** Mark a pending topup failed/cancelled (never credits). */
export async function failTopup(reference: string, status: 'failed' | 'cancelled') {
  await db.walletTopups.updateMany({
    where: { reference, status: 'pending' },
    data: { status },
  })
}
