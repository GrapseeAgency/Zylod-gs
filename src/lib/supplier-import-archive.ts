import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'

export type ImportOutcome = 'processing' | 'created' | 'partial' | 'failed' | 'unconfirmed'
export interface ImportIssue { row: number; error: string }
type Counts = { status: string; totalRows: number; successCount: number; failureCount: number; errors: string | null }

export function importEvidence(u: Counts) {
  const issues: ImportIssue[] = []
  const {status, totalRows, successCount, failureCount} = u
  let malformed = false
  if (u.errors !== null) {
    try {
      const value: unknown = JSON.parse(u.errors)
      if (!Array.isArray(value)) malformed = true
      else {
        const seen = new Set<number>()
        for (const x of value) {
          if (!x || !Number.isSafeInteger(x.row) || x.row < 2 || x.row > totalRows + 1 || seen.has(x.row) || typeof x.error !== 'string' || !x.error.trim()) {
            malformed = true
            continue
          }
          seen.add(x.row)
          issues.push({row:x.row, error:x.error})
        }
      }
    } catch { malformed = true }
  }
  const countsBalance = [successCount, failureCount, totalRows].every(n => Number.isSafeInteger(n) && n >= 0)
    && totalRows > 0 && successCount + failureCount === totalRows
  const detailComplete = !malformed && issues.length === failureCount
  let outcome: ImportOutcome = 'unconfirmed'
  if (status === 'processing') outcome = 'processing'
  else if (countsBalance) {
    if (status === 'failed' && !successCount) outcome = 'failed'
    if (status === 'completed' && successCount > 0) {
      // Missing error text is not evidence that every row passed.
      if (failureCount > 0) outcome = 'partial'
      else if (detailComplete) outcome = 'created'
    }
  }
  return {outcome, errors:issues, detailComplete}
}

export class InvalidImportArchive extends Error {}
const invalid = () => new InvalidImportArchive('Invalid import-history filter or page.')
const statuses = ['processing','completed','failed'] as const
const scopeFor = (owner:string,q:string,status:string) => createHash('sha256').update(JSON.stringify(['supplier-imports-v1',owner,q,status])).digest('hex')
function cursorAt(scope:string, createdAt:Date, id:string) {
  return Buffer.from(JSON.stringify({v:1,scope,at:createdAt.toISOString(),id})).toString('base64url')
}
function anchorFor(raw:string|null, scope:string) {
  if (raw === null) return null
  try {
    if (raw.length>900 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw invalid()
    const p = JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
    const at = new Date(p.at)
    if (p.v!==1 || p.scope!==scope || typeof p.id!=='string' || !p.id || p.id.length>140 || at.toISOString()!==p.at) throw invalid()
    return {at, id:p.id as string}
  } catch { throw invalid() }
}

export async function supplierImportPage(tx: Pick<Prisma.TransactionClient, 'sellerBulkUploads'>, owner:string, search:URLSearchParams) {
  if (['q','status','limit','cursor'].some(k=>search.getAll(k).length>1)) throw invalid()
  const q=(search.get('q')??'').trim(),status=search.get('status')??'all',rawLimit=search.get('limit')??'50'
  if(q.length>160 || !['all','other',...statuses].includes(status) || !/^\d{1,2}$/.test(rawLimit) || +rawLimit<1 || +rawLimit>50)throw invalid()
  const limit=+rawLimit,scope=scopeFor(owner,q,status),a=anchorFor(search.get('cursor'),scope)
  const where:Prisma.sellerBulkUploadsWhereInput={supplierId:owner,...(q?{fileName:{contains:q}}:{}),
    ...(status==='all'?{}:status==='other'?{status:{notIn:[...statuses]}}:{status})}
  const select={id:true,fileName:true,status:true,totalRows:true,successCount:true,failureCount:true,errors:true,createdAt:true} as const
  const [matching,rows]=await Promise.all([tx.sellerBulkUploads.count({where}),tx.sellerBulkUploads.findMany({where:{...where,...(a?{OR:[{createdAt:{lt:a.at}},{createdAt:a.at,id:{lt:a.id}}]}:{})},
    orderBy:[{createdAt:'desc'},{id:'desc'}],take:limit+1,select})])
  const visible=rows.slice(0,limit),last=visible.at(-1)
  return {success:true,data:visible.map(u=>({...u,...importEvidence(u)})),page:{matching,limit,q,status,nextCursor:rows.length>limit&&last?cursorAt(scope,last.createdAt,last.id):null}}
}
