import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { transferEvidenceSchema, assertUnusedTransferReference } from '@/lib/outbound-transfers'

/**
 * Task 107: THE PAYOUT RAIL (shared contracts). Withdrawal requests are a
 * verification queue, not a ledger event: a request creates a PENDING
 * sellerPayouts row and HOLDS the amount (available = wallet balance − the
 * supplier's own pending/processing rows) without touching the wallet;
 * only an admin decision moves money — complete debits for real with a
 * transfer reference on record, reject frees the hold. Terminal states
 * (completed/failed) can never be re-decided.
 */

const METHODS = ['bank', 'bKash', 'Nagad', 'Upay', 'Rocket'] as const

export const withdrawSchema = z
  .object({
    amount: z.number().positive('Amount must be positive'),
    method: z.enum(METHODS),
    accountNumber: z.string().trim().min(6, 'Account number is required').max(40),
    holderName: z.string().trim().min(2, 'Beneficiary name is required').max(80),
    bankName: z.string().trim().max(80).optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (!Number.isFinite(d.amount) || Math.abs(d.amount - Math.round(d.amount * 100)/100) > 1e-8) ctx.addIssue({ code: 'custom', message: 'Withdrawal amount must be in whole poisha' })
    if (d.amount < 50) ctx.addIssue({ code: 'custom', message: 'Minimum withdrawal is ৳50' })
  })

export const payoutDecisionSchema = z
  .object({
    action: z.enum(['complete', 'reject']),
    reference: z.string().trim().min(3, 'Transfer reference is required to complete a payout (TRXID / bank ref)').max(64).optional(),
    note: z.string().trim().max(500).optional(),
    transferEvidence: transferEvidenceSchema.optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.action === 'complete' && !d.reference) {
      ctx.addIssue({ code: 'custom', message: 'Transfer reference is required to complete a payout (TRXID / bank ref)' })
    }
    if (d.action === 'complete' && !d.transferEvidence) ctx.addIssue({code:'custom', message:'Completed external transfer evidence is required'})
    if (d.action === 'reject' && (d.reference || d.transferEvidence)) ctx.addIssue({code:'custom', message:'A rejected payout cannot claim a completed transfer'})
  })

/**
 * Task 119: the BUYER withdrawal request contract — same shape and holds
 * doctrine as the seller rail; validated against the buyer's own wallet at
 * request time (available = balance − own pending/processing buyerPayouts).
 */
export const buyerWithdrawSchema = withdrawSchema

export function normalizePayoutMethod(method: string): string {
  const map: Record<string, string> = {
    bank: 'bank_transfer',
    bKash: 'bkash',
    Nagad: 'nagad',
    Upay: 'upay',
    Rocket: 'rocket',
  }
  return map[method] ?? method.toLowerCase()
}

export function shapeAdminPayout(
  row: {
    id: string
    supplierId: string
    amount: number
    method: string
    status: string
    destination: string | null
    reference: string | null
    fee: number
    processedAt: Date | null
    createdAt: Date
  },
  companyName?: string
) {
  return {
    id: row.id,
    supplierId: row.supplierId,
    ...(companyName !== undefined ? { companyName } : {}),
    amount: row.amount,
    method: row.method,
    status: row.status,
    destination: row.destination,
    reference: row.reference,
    fee: row.fee,
    processedAt: row.processedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

export function shapeAdminBuyerPayout(
  row: {
    id: string
    userId: string
    amount: number
    method: string
    status: string
    destination: string | null
    reference: string | null
    fee: number
    processedAt: Date | null
    createdAt: Date
  },
  claimant?: { displayName: string | null; email: string | null }
) {
  return {
    id: row.id,
    userId: row.userId,
    ...(claimant !== undefined ? { claimant } : {}),
    amount: row.amount,
    method: row.method,
    status: row.status,
    destination: row.destination,
    reference: row.reference,
    fee: row.fee,
    processedAt: row.processedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

export class PayoutConflict extends Error {
  constructor(message: string, public status = 409) { super(message) }
}
/** Funds committed to a pending withdrawal cannot be spent again. */
export async function pendingBuyerHold(tx: Prisma.TransactionClient, userId: string): Promise<number> {
  const held=await tx.buyerPayouts.aggregate({where:{userId,status:{in:['pending','processing']}},_sum:{amount:true}})
  return Math.round((held._sum.amount??0)*100)/100
}
export async function assertUniquePayoutReference(tx: Prisma.TransactionClient, reference: string, _method: string) {
  return assertUnusedTransferReference(tx,reference)
}
