import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { db } from './db'
import { invalidateCacheKeys } from './api-cache'

export class ListingIssue extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
type Tx = Prisma.TransactionClient
type Phase = 'approved' | 'submitted' | 'rejected' | 'withdrawn' | 'decision_unclassified' | 'unrecorded' | 'conflicting'
type Filter = 'all' | 'public' | 'hidden' | Phase
type Selection = { productId: string; targetActive: boolean }
type Item = {
  id: string; name: string; sku: string | null; categoryId: string;
  unit: string; bundleSize: number | null; basePrice: number; currency: string;
  moq: number; stockQuantity: number; isApproved: boolean | number; isActive: boolean | number;
  createdAt: Date; updatedAt: Date; phase: Phase; decisionAt: Date | number | bigint | string | null;
  recordedAction: string | null; decisionReason: string | null;
}
const states: Filter[] = ['all', 'public', 'hidden', 'approved', 'submitted', 'rejected', 'withdrawn', 'decision_unclassified', 'unrecorded', 'conflicting']
const H = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const okId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200
export const okListingKey = (v: string | null): v is string => !!v && /^[\w-]{16,100}$/.test(v)
function moment(v: Date | number | bigint | string): string {
  const value = typeof v === 'bigint' || (typeof v === 'string' && /^-?\d{1,15}$/.test(v)) ? Number(v) : v
  return (value instanceof Date ? value : new Date(value)).toISOString()
}
async function seller(tx: Tx, userId: string, approved: boolean) {
  const found = await tx.supplierProfiles.findUnique({
    where: { userId },
    select: { id: true, companyName: true, verificationStatus: true, user: { select: { userType: true, accountStatus: true } } },
  })
  if (!found || found.user.userType !== 'supplier' || found.user.accountStatus !== 'active') throw new ListingIssue(403, 'SUPPLIER_ROLE_REQUIRED')
  if (approved && found.verificationStatus !== 'approved') throw new ListingIssue(403, 'SUPPLIER_APPROVAL_REQUIRED')
  return { id: found.id, companyName: found.companyName, verificationStatus: found.verificationStatus }
}

// One named shop only. A false catalog flag does not establish that a moderator
// rejected a listing. Only the recorded last decision or original filing does.
// Tied opposite decisions, or a flag contradicting the latest recorded decision,
// remain explicit conflicts; we do not use an arbitrary UUID to pick a winner.
function evidenceFor(scope:Prisma.Sql) {
  return Prisma.sql`WITH own AS (
    SELECT id,supplierId,name,sku,categoryId,unit,bundleSize,basePrice,currency,moq,stockQuantity,isApproved,isActive,createdAt,updatedAt
    FROM products WHERE ${scope}
  ), times AS (
    SELECT a.entityId AS productId,MAX(a.createdAt) AS at
    FROM auditLogs a JOIN own ON own.id=a.entityId
    WHERE a.entityType='products' AND a.action IN ('product_approve','product_reject')
    GROUP BY a.entityId
  ), records AS (
    SELECT a.*,CASE WHEN a.action='product_reject' AND json_valid(a.metadata) THEN CASE
      WHEN json_extract(a.metadata,'$.decisionSource')='approved_listing_unpublished' OR json_extract(a.metadata,'$.before.isApproved')=1 THEN 'withdrawn'
      WHEN json_extract(a.metadata,'$.decisionSource')='unpublished_listing_rejected' OR json_extract(a.metadata,'$.before.isApproved')=0 THEN 'rejected'
      ELSE 'decision_unclassified' END ELSE 'decision_unclassified' END AS rejectKind
    FROM auditLogs a JOIN times t ON a.entityId=t.productId AND a.createdAt=t.at WHERE a.entityType='products' AND a.action IN ('product_approve','product_reject')
  ), decisions AS (
    SELECT t.productId,t.at,COUNT(DISTINCT a.action) AS kinds,MIN(a.action) AS lastAction,
      CASE WHEN COUNT(DISTINCT a.rejectKind)=1 THEN MIN(a.rejectKind) ELSE 'conflicting' END AS rejectKind,
      CASE WHEN COUNT(*)=1 THEN MAX(CASE WHEN json_valid(a.metadata) THEN CASE WHEN json_type(a.metadata,'$.reason')='text' THEN json_extract(a.metadata,'$.reason') END END) END AS reason
    FROM times t JOIN records a ON a.entityId=t.productId AND a.createdAt=t.at
    WHERE a.entityType='products' AND a.action IN ('product_approve','product_reject')
    GROUP BY t.productId,t.at
  ), result AS (
    SELECT p.*,d.at AS decisionAt,CASE WHEN d.kinds=1 THEN d.lastAction END AS recordedAction,d.reason AS decisionReason,CASE
      WHEN d.kinds>1 OR (d.lastAction='product_reject' AND p.isApproved=1) OR (d.lastAction='product_approve' AND p.isApproved=0) THEN 'conflicting'
      WHEN p.isApproved=1 THEN 'approved'
      WHEN d.lastAction='product_reject' THEN d.rejectKind
      WHEN EXISTS(SELECT 1 FROM sellerProductCreateReceipts f WHERE f.productId=p.id AND f.supplierId=p.supplierId)
        OR EXISTS(SELECT 1 FROM auditLogs f WHERE f.entityType='products' AND f.entityId=p.id AND f.action='product_created') THEN 'submitted'
      ELSE 'unrecorded' END AS phase
    FROM own p LEFT JOIN decisions d ON d.productId=p.id
  )`
}
const evidence = (supplierId:string)=>evidenceFor(Prisma.sql`supplierId=${supplierId}`)
/** Only for the authenticated admin page's already selected rows. */
export async function selectedModerationEvidence(ids:string[]){
  if(!ids.length)return new Map<string,ReturnType<typeof present>>()
  if(ids.length>50)throw new ListingIssue(400,'MODERATION_PAGE_TOO_LARGE')
  const rows=await db.$queryRaw<Item[]>`${evidenceFor(Prisma.sql`id IN (${Prisma.join(ids)})`)} SELECT * FROM result`
  return new Map(rows.map(r=>[r.id,present(r)]))
}
const publicRules = (r: Item) => Boolean(r.isApproved) && Boolean(r.isActive)
function present(r: Item) {
  return {
    id: r.id, name: r.name, sku: r.sku, categoryId: r.categoryId, unit: r.unit, bundleSize: r.bundleSize,
    declaredBasePrice: r.basePrice, currency: r.currency, moq: r.moq, declaredStock: r.stockQuantity,
    isActive: !!r.isActive, isApproved: !!r.isApproved, catalogFlagsAllowPublic: publicRules(r),
    moderation: r.phase, latestStaffDecision:r.recordedAction==='product_approve'?'approved':r.recordedAction==='product_reject'?(r.phase==='withdrawn'?'withdrawn':r.phase==='rejected'?'rejected':'not_distinguished'):null,
    // One private explanation from the exact recorded decision, never a guessed reason.
    latestStaffReason:r.recordedAction&&typeof r.decisionReason==='string'&&r.decisionReason.trim()?r.decisionReason:null,
    lastDecisionAt: r.decisionAt == null ? null : moment(r.decisionAt),
    createdAt: moment(r.createdAt), updatedAt: moment(r.updatedAt),
  }
}
function parsePosition(raw: string | null, scope: string) {
  if (raw === null) return null
  try {
    if (!/^[\w-]{1,2000}$/.test(raw)) throw Error()
    const [v,tag,stamp,id] = JSON.parse(Buffer.from(raw,'base64url').toString())
    if (v!==1 || tag!==scope || !okId(id) || typeof stamp!=='string' || new Date(stamp).toISOString()!==stamp) throw Error()
    return { id, date: new Date(stamp) }
  } catch { throw new ListingIssue(400, 'LISTING_POSITION_MISMATCH') }
}
export async function listingRegister(ownerId: string, q: URLSearchParams) {
  if ([...q.keys()].some(k=>!['state','q','id','limit','after'].includes(k)||q.getAll(k).length!==1)) throw new ListingIssue(400, 'INVALID_LISTING_QUERY')
  const state = (q.get('state') ?? 'all') as Filter, query = (q.get('q') ?? '').trim()
  const id = q.get('id'), limit = Number(q.get('limit') ?? 20)
  if (!states.includes(state) || query.length>200 || !Number.isSafeInteger(limit) || limit<1 || limit>50 || id!==null&&(!okId(id)||q.size!==1)) throw new ListingIssue(400, 'INVALID_LISTING_QUERY')
  return db.$transaction(async tx => {
    const profile = await seller(tx,ownerId,true), scope = H([1,ownerId,profile.id,state,query]), pos = parsePosition(q.get('after'),scope)
    const search = query ? Prisma.sql`AND (instr(lower(r.name),lower(${query}))>0 OR instr(lower(COALESCE(r.sku,'')),lower(${query}))>0 OR EXISTS (SELECT 1 FROM productVariants v WHERE v.productId=r.id AND instr(lower(COALESCE(v.sku,'')),lower(${query}))>0))` : Prisma.empty
    const selected = state==='all' ? Prisma.empty : state==='public' ? Prisma.sql`AND r.isActive=1 AND r.isApproved=1` : state==='hidden' ? Prisma.sql`AND r.isActive=0` : Prisma.sql`AND r.phase=${state}`
    const from = Prisma.sql`FROM result r WHERE 1=1 ${id ? Prisma.sql`AND r.id=${id}` : Prisma.empty} ${search} ${selected}`
    const [tot, rows] = await Promise.all([
      tx.$queryRaw<{n: bigint}[]>`${evidence(profile.id)} SELECT COUNT(*) AS n ${from}`,
      tx.$queryRaw<Item[]>`${evidence(profile.id)} SELECT r.* ${from} ${pos ? Prisma.sql`AND (r.createdAt<${pos.date} OR (r.createdAt=${pos.date} AND r.id<${pos.id}))` : Prisma.empty} ORDER BY r.createdAt DESC,r.id DESC LIMIT ${id?1:limit+1}`,
    ])
    if (id && !rows.length) throw new ListingIssue(404,'LISTING_NOT_FOUND')
    const page = rows.slice(0,limit), last = page.at(-1)
    const next = rows.length>limit&&last ? Buffer.from(JSON.stringify([1,scope,moment(last.createdAt),last.id])).toString('base64url') : null
    return { ownerId, supplier:profile, state, query, total:Number(tot[0].n), rows:page.map(present), next, hardDeleteAvailable:false }
  })
}
export function selection(b: unknown): Selection {
  const v=b as Partial<Selection>|null
  if (!v || !okId(v.productId) || typeof v.targetActive!=='boolean') throw new ListingIssue(422,'INVALID_VISIBILITY_SELECTION')
  return { productId:v.productId,targetActive:v.targetActive }
}
async function review(tx:Tx,ownerId:string,input:Selection) {
  const profile=await seller(tx,ownerId,true)
  const [row]=await tx.$queryRaw<Item[]>`${evidence(profile.id)} SELECT * FROM result WHERE id=${input.productId}`
  if(!row)throw new ListingIssue(404,'LISTING_NOT_FOUND')
  if(!!row.isActive===input.targetActive)throw new ListingIssue(409,'LISTING_VISIBILITY_UNCHANGED')
  const current=present(row),historicalOrderLines=await tx.orderItems.count({where:{productId:row.id}})
  const data={ownerId,supplier:profile,productId:row.id,current,targetActive:input.targetActive,catalogFlagsAllowPublicAfter:input.targetActive&&!!row.isApproved,historicalOrderLines,ordersCancelled:false,stockChanged:false,approvalChanged:false,hardDelete:false}
  return {...data,reviewRevision:H(data)}
}
export const visibilityReview=(owner:string,body:unknown)=>db.$transaction(tx=>review(tx,owner,selection(body)))
const receiptId=(owner:string,key:string)=>'listing-visibility-'+H([owner,key])
export async function visibilityOriginal(owner:string,key:string,tx:Pick<Tx,'auditLogs'>=db) {
  const log=await tx.auditLogs.findFirst({where:{id:receiptId(owner,key),actorId:owner,action:'product_visibility_changed'},select:{metadata:true,entityId:true}})
  if(!log)return null
  const r=JSON.parse(log.metadata??'null')?.reviewedOriginal
  if(!r||r.ownerId!==owner||r.productId!==log.entityId)throw new ListingIssue(503,'VISIBILITY_ORIGINAL_UNAVAILABLE')
  return r
}
export async function fileVisibility(owner:string,key:string,raw:unknown) {
  const input=selection(raw),body=raw as Record<string,unknown>
  if(body.confirmListingVisibility!==true||typeof body.reviewRevision!=='string')throw new ListingIssue(428,'VISIBILITY_REVIEW_REQUIRED')
  try {
    const value=await db.$transaction(async tx=>{
      if(await visibilityOriginal(owner,key,tx))throw new ListingIssue(409,'READ_VISIBILITY_ORIGINAL')
      const before=await review(tx,owner,input)
      if(before.reviewRevision!==body.reviewRevision)throw new ListingIssue(409,'VISIBILITY_REVIEW_CHANGED')
      const changed=await tx.products.updateMany({where:{id:input.productId,supplierId:before.supplier.id,isActive:before.current.isActive,isApproved:before.current.isApproved,updatedAt:new Date(before.current.updatedAt)},data:{isActive:input.targetActive}})
      if(changed.count!==1)throw new ListingIssue(409,'VISIBILITY_REVIEW_CHANGED')
      const now=new Date(),result={ownerId:owner,productId:input.productId,supplierProfileId:before.supplier.id,productName:before.current.name,previousActive:before.current.isActive,recordedActive:input.targetActive,catalogFlagsAllowedPublic:before.catalogFlagsAllowPublicAfter,moderation:before.current.moderation,historicalOrderLines:before.historicalOrderLines,recordedAt:now.toISOString(),ordersCancelled:false,stockChanged:false,hardDelete:false}
      await tx.auditLogs.create({data:{id:receiptId(owner,key),actorId:owner,action:'product_visibility_changed',entityType:'products',entityId:input.productId,createdAt:now,metadata:JSON.stringify({before:{isActive:before.current.isActive},after:{isActive:input.targetActive},reviewedOriginal:result})}})
      return result
    })
    invalidateCacheKeys('products:list:','brands:list:','categories:tree')
    return value
  } catch(e) {if(await visibilityOriginal(owner,key))throw new ListingIssue(409,'READ_VISIBILITY_ORIGINAL');throw e}
}
