import { Prisma } from '@prisma/client'
import { z } from 'zod'

export const transferEvidenceSchema = z.object({
  amount: z.number().positive().finite(),
  settledAt: z.string().datetime({ offset: true }),
  statementLocator: z.string().trim().min(4).max(120).regex(/^[a-zA-Z0-9._:/-]+$/, 'Enter an internal statement/receipt identifier, not document contents'),
  beneficiaryConfirmed: z.literal(true),
  completedExternally: z.literal(true),
}).strict()
export type TransferEvidence = z.infer<typeof transferEvidenceSchema>
export class TransferEvidenceConflict extends Error {
  constructor(message: string, public status = 409) { super(message) }
}
const cents = (n: number) => Math.round(n * 100)

export function validateExternalTransfer(evidence: TransferEvidence, expectedAmount: number, notBefore: Date) {
  if (!Number.isSafeInteger(cents(evidence.amount)) || Math.abs(evidence.amount - cents(evidence.amount) / 100) > 1e-8 ||
      cents(evidence.amount) !== cents(expectedAmount)) {
    throw new TransferEvidenceConflict('The externally settled amount must exactly match the ledger amount in BDT', 422)
  }
  const settledAt = new Date(evidence.settledAt)
  if (settledAt.getTime() < notBefore.getTime() || settledAt.getTime() > Date.now()) {
    throw new TransferEvidenceConflict('Settlement time must be after the authorized request and not in the future', 422)
  }
  if (/https?:\/\//i.test(evidence.statementLocator)) {
    throw new TransferEvidenceConflict('Use a private internal evidence identifier, not a public document link', 422)
  }
  return settledAt
}

// Treat outgoing references conservatively as unique across payment methods.
// In particular a mobile-banking refund cannot re-use a bKash payout reference
// by changing its method label. Do not rewrite or delete legacy evidence.
export async function assertUnusedTransferReference(tx: Prisma.TransactionClient, reference: string) {
  const key = reference.trim().toUpperCase()
  const history = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM buyerPayouts WHERE status = 'completed' AND UPPER(TRIM(reference)) = ${key}
    UNION ALL SELECT id FROM sellerPayouts WHERE status = 'completed' AND UPPER(TRIM(reference)) = ${key}
    UNION ALL SELECT id FROM refunds WHERE status = 'processed' AND UPPER(TRIM(reference)) = ${key}
    LIMIT 1`
  if (history.length || await tx.outboundTransferRecords.findUnique({ where: { referenceKey: key }, select: { id: true } })) {
    throw new TransferEvidenceConflict('This external transfer reference is already recorded on an outbound ledger')
  }
  return key
}

export async function recordExternalTransfer(tx: Prisma.TransactionClient, input: {
  rail: 'seller_payout' | 'buyer_payout' | 'return_refund' | 'cancellation_refund',
  ledgerEntryId: string, beneficiaryUserId: string, amount: number, method: string,
  reference: string, referenceKey: string, evidence: TransferEvidence, settledAt: Date, actorId: string, scopeJson?:string
}) {
  try {
    const row = await tx.outboundTransferRecords.create({data:{
      referenceKey: input.referenceKey, rail: input.rail, ledgerEntryId: input.ledgerEntryId,
      beneficiaryUserId: input.beneficiaryUserId, amount: input.amount, method: input.method,
      reference: input.reference, statementLocator: input.evidence.statementLocator,scopeJson:input.scopeJson,
      settledAt: input.settledAt, attestedById: input.actorId,
    }})
    return row
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new TransferEvidenceConflict('External transfer evidence has already been recorded')
    }
    throw error
  }
}

export function shapeTransferEvidence(record: {id: string, amount: number, method: string, reference: string, statementLocator: string, settledAt: Date, attestedById: string, createdAt: Date} | null | undefined) {
  return record ? {id:record.id, amount:record.amount, method:record.method, reference:record.reference, statementLocator:record.statementLocator,
    settledAt:record.settledAt.toISOString(), attestedById:record.attestedById, recordedAt:record.createdAt.toISOString(), verification:'operator_attested' as const} : null
}
