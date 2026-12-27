import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'

type Rail = 'sample' | 'inspection'
type InitialStatus = 'requested' | 'pending'
export type ServiceFilingReceipt = { id: string; status: InitialStatus; createdAt: string }
const filingScope = (rail: Rail) => rail==='sample'
  ? {action:'sample_requested',entityType:'sampleOrders',status:'requested' as const}
  : {action:'inspection_requested',entityType:'inspectionRequests',status:'pending' as const}

export const validServiceRequestKey = (key: string) => /^[A-Za-z0-9_-]{16,100}$/.test(key)
export const serviceRequestHash = (intent: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(intent)).digest('hex')
export class ServiceFilingConflict extends Error {
  constructor(message: string, readonly existingId?: string) { super(message) }
}

/** Only a traceable original explicit filing key identifies a retry. An
 * older unkeyed sample or inspection is not inferred from content or state. */
export async function existingServiceFiling(tx: Prisma.TransactionClient, rail: Rail, buyerId: string, key: string, hash: string) {
  const scope=filingScope(rail)
  const rows=await tx.$queryRaw<Array<{entityId:string|null;metadata:string|null}>>(Prisma.sql`
    SELECT entityId,metadata FROM auditLogs
    WHERE actorId=${buyerId} AND action=${scope.action} AND entityType=${scope.entityType}
      AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.serviceRequestKey')=${key}
  `)
  if (!rows.length) return null
  if (rows.length!==1) throw new ServiceFilingConflict('Earlier request evidence is ambiguous. Review your request history.')
  let saved: {serviceFilingVersion?:number;serviceRequestKey?:string;serviceRequestHash?:string;filingReceipt?:ServiceFilingReceipt}
  try {saved=JSON.parse(rows[0].metadata||'')} catch {throw new ServiceFilingConflict('Earlier request evidence is unavailable. Review your request history.')}
  const receipt=saved?.filingReceipt
  if (saved?.serviceFilingVersion!==1 || saved?.serviceRequestKey!==key || !receipt ||
      typeof receipt.id!=='string' || !receipt.id || receipt.id!==rows[0].entityId ||
      receipt.status!==scope.status || typeof receipt.createdAt!=='string')
    throw new ServiceFilingConflict('Earlier request evidence is unavailable. Review your request history.')
  if (saved.serviceRequestHash!==hash) throw new ServiceFilingConflict('This key already records a different request. Use a new key for a deliberately new request.',receipt.id)
  return receipt
}

/** Extend the existing immutable creation audit, not the mutable current
 * lifecycle row. Actual address/SKU/notes remain in their existing records. */
export function serviceFilingMetadata(rail: Rail, row: {id:string;status:string;createdAt:Date}, key: string|null, hash: string|null) {
  if (!key||!hash) return {receipt:null,metadata:{}}
  const expected=filingScope(rail).status
  if (row.status!==expected) throw new Error('Expected initial service filing status')
  const receipt: ServiceFilingReceipt={id:row.id,status:expected,createdAt:row.createdAt.toISOString()}
  return {receipt,metadata:{serviceFilingVersion:1,serviceRequestKey:key,serviceRequestHash:hash,filingReceipt:receipt}}
}
