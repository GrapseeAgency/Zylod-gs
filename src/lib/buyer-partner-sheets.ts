import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
import {savedProduct} from './saved-product-projection'
import {savedListing} from './buyer-saved-register'
type Tx=Prisma.TransactionClient
export class PartnerIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const issue=(s:number,c:string)=>new PartnerIssue(s,c),H=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const idOk=(s:unknown):s is string=>typeof s==='string'&&!!s&&s.length<=190
const sameKeys=(b:Record<string,unknown>,s:string[])=>Object.keys(b).sort().join('|')===s.sort().join('|')
type IssueIntent={action:'issue';ownerId:string;source:'wishlist'|'collection';collectionId:string|null;rowIds:string[];days:1|7|30;showPrices:boolean}
type Revoke={action:'revoke';ownerId:string;sheetId:string}
type Intent=IssueIntent|Revoke
export function partnerIntent(v:unknown):Intent{
 if(!v||typeof v!=='object'||Array.isArray(v))throw issue(422,'REVIEW_PARTNER_SELECTION')
 const b=v as Record<string,unknown>;if(!idOk(b.ownerId))throw issue(422,'OWNER_REQUIRED')
 if(b.action==='revoke'){if(!sameKeys(b,['ownerId','action','sheetId'])||!idOk(b.sheetId))throw issue(422,'EXACT_GRANT_REQUIRED');return {ownerId:b.ownerId,action:'revoke',sheetId:b.sheetId}}
 if(b.action!=='issue'||!sameKeys(b,['ownerId','action','source','collectionId','rowIds','days','showPrices'])||b.source!=='wishlist'&&b.source!=='collection'||b.source==='collection'&&!idOk(b.collectionId)||b.source==='wishlist'&&b.collectionId!==null||!Array.isArray(b.rowIds)||!b.rowIds.length||b.rowIds.length>100||!b.rowIds.every(idOk)||new Set(b.rowIds).size!==b.rowIds.length||![1,7,30].includes(b.days as number)||typeof b.showPrices!=='boolean')throw issue(422,'EXACT_PARTNER_SELECTION_REQUIRED')
 return {ownerId:b.ownerId,action:'issue',source:b.source,collectionId:b.collectionId as string|null,rowIds:[...b.rowIds].sort(),days:b.days as IssueIntent['days'],showPrices:b.showPrices}
}
const card={id:true,ownerId:true,source:true,collectionId:true,showPrices:true,createdAt:true,expiresAt:true,revokedAt:true,_count:{select:{members:true}}} as const
type Card=Prisma.buyerPartnerSheetsGetPayload<{select:typeof card}>
const projected=(r:Card)=>({id:r.id,source:r.source,collectionId:r.collectionId,createdAt:r.createdAt,expiresAt:r.expiresAt,revokedAt:r.revokedAt,memberCountAtIssue:r._count.members,showPrices:r.showPrices,audience:'anyone_with_link',status:r.revokedAt?'revoked':r.expiresAt.getTime()<=Date.now()?'expired':'active',readOnly:true})
async function selected(tx:Tx,owner:string,i:IssueIntent){
 if(i.source==='collection'&&!await tx.collections.findFirst({where:{id:i.collectionId!,userId:owner},select:{id:true}}))throw issue(404,'COLLECTION_NOT_FOUND')
 const where={id:{in:i.rowIds},product:{isActive:true,isApproved:true}},cols={id:true,product:savedProduct}
 const records=i.source==='wishlist'?await tx.wishlists.findMany({where:{...where,buyerId:owner},select:cols,orderBy:{id:'asc'}}):await tx.collectionItems.findMany({where:{...where,collectionId:i.collectionId!},select:cols,orderBy:{id:'asc'}})
 if(records.length!==i.rowIds.length)throw issue(409,'REVIEWED_PARTNER_SOURCE_CHANGED')
 return records.map(r=>{const g=savedListing(r.product);return {id:r.id,productId:g.productId,name:g.name,unit:g.purchasingUnit,moq:g.moq,minimumQuote:i.showPrices?g.minimumQuote:null}})
}
async function preview(tx:Tx,owner:string,i:Intent){
 if(owner!==i.ownerId)throw issue(409,'ACCOUNT_CHANGED')
 if(i.action==='revoke'){const s=await tx.buyerPartnerSheets.findFirst({where:{id:i.sheetId,ownerId:owner},select:card});if(!s)throw issue(404,'PARTNER_SHEET_NOT_FOUND');const p=projected(s);if(p.status!=='active')throw issue(409,'SHEET_ALREADY_INACTIVE');return {ownerId:owner,action:'revoke' as const,sheet:p,reviewKey:H([1,i,s.createdAt.toISOString(),p.status]),linkIssued:false}}
 const rows=await selected(tx,owner,i);return {ownerId:owner,action:'issue' as const,source:i.source,collectionId:i.collectionId,days:i.days,showPrices:i.showPrices,rows,audience:'anyone_with_link',privateNotesShared:false,readOnly:true,reviewKey:H([1,i,rows]),linkIssued:false}
}
export const previewPartner=(owner:string,i:Intent)=>db.$transaction(tx=>preview(tx,owner,i))
const action='reviewed_partner_sheet_changed',entityType='buyer_partner_sheet',receipt=(o:string,k:string)=>'partner-sheet-original-'+H([1,o,k])
async function original(tx:Tx,owner:string,key:string,review?:string){
 const a=await tx.auditLogs.findFirst({where:{id:receipt(owner,key),actorId:owner,action,entityType},select:{metadata:true}});if(!a)throw issue(404,'PARTNER_ORIGINAL_NOT_FOUND');const r=JSON.parse(a.metadata??'null');if(!r||r.ownerId!==owner||review&&review!==r.intentHash)throw issue(409,'PARTNER_ORIGINAL_CHANGED')
 // An old receipt never reactivates a link. Raw bearer material stays out of general audits.
 const s=await tx.buyerPartnerSheets.findFirst({where:{id:r.sheetId,ownerId:owner},select:{...card,linkToken:true}}),active=s&&projected(s).status==='active'&&(!s.collectionId||!!await tx.collections.findFirst({where:{id:s.collectionId,userId:owner},select:{id:true}}))
 return {...r,currentStatus:s?.collectionId&&!active&&!s.revokedAt&&s.expiresAt.getTime()>Date.now()?'source_unavailable':s?projected(s).status:'unavailable',linkToken:r.action==='issue'&&active?s!.linkToken:null}
}
export const originalPartner=(owner:string,key:string)=>db.$transaction(tx=>original(tx,owner,key))
export async function partnerFile(owner:string,i:Intent,key:string,reviewKey:string){
 if(i.ownerId!==owner)throw issue(409,'ACCOUNT_CHANGED')
 const digest=H([i,reviewKey]),unlock=await acquireCheckoutKey(owner,key)
 try{return await checkoutTransaction(true,async tx=>{
  let prior;try{prior=await original(tx,owner,key,digest)}catch(e){if(!(e instanceof PartnerIssue)||e.status!==404)throw e}if(prior)return {data:prior,created:false}
  const p=await preview(tx,owner,i);if(p.reviewKey!==reviewKey)throw issue(409,'REVIEWED_PARTNER_SOURCE_CHANGED');const when=new Date()
  let sheetId:string
  if(i.action==='issue'&&p.action==='issue'){sheetId=randomUUID();await tx.buyerPartnerSheets.create({data:{id:sheetId,ownerId:owner,source:i.source,collectionId:i.collectionId,showPrices:i.showPrices,linkToken:randomBytes(32).toString('base64url'),createdAt:when,expiresAt:new Date(when.getTime()+i.days*86400000),members:{create:p.rows.map(r=>({memberId:r.id,productId:r.productId}))}}})}
  else if(i.action==='revoke'){sheetId=i.sheetId;const n=await tx.buyerPartnerSheets.updateMany({where:{id:sheetId,ownerId:owner,revokedAt:null,expiresAt:{gt:when}},data:{revokedAt:when}});if(n.count!==1)throw issue(409,'SHEET_ALREADY_INACTIVE')}
  else throw issue(409,'PARTNER_REVIEW_CHANGED')
  const r=await tx.buyerPartnerSheets.findUniqueOrThrow({where:{id:sheetId},select:card}),result={ownerId:owner,sheetId,action:i.action,intentHash:digest,sourceAtFiling:r.source,collectionIdAtFiling:r.collectionId,memberCountAtIssue:r._count.members,showPricesAtIssue:r.showPrices,expiresAt:r.expiresAt.toISOString(),filedAt:when.toISOString(),readOnly:true,externalMessageSent:false}
  await tx.auditLogs.create({data:{id:receipt(owner,key),actorId:owner,action,entityType,entityId:sheetId,metadata:JSON.stringify(result),createdAt:when}});return {data:await original(tx,owner,key,digest),created:true}
 })}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')return {data:await db.$transaction(tx=>original(tx,owner,key,digest)),created:false};throw e}finally{unlock()}
}
export async function partnerWindow(owner:string,q:URLSearchParams){
 if([...q.keys()].some(k=>!['id','after','limit'].includes(k)||q.getAll(k).length!==1))throw issue(400,'INVALID_PARTNER_WINDOW');const id=q.get('id'),raw=q.get('after'),limit=Number(q.get('limit')??20);if(!Number.isInteger(limit)||limit<1||limit>50||id!==null&&(!idOk(id)||q.size!==1))throw issue(400,'INVALID_PARTNER_WINDOW')
 let pos:{id:string;at:Date}|null=null;if(raw!==null){try{if(!/^[A-Za-z0-9_-]{1,1200}$/.test(raw))throw Error();const z=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!Array.isArray(z)||z.length!==4||z[0]!==1||z[1]!==owner||!idOk(z[2])||new Date(z[3]).toISOString()!==z[3])throw Error();pos={id:z[2],at:new Date(z[3])}}catch{throw issue(400,'INVALID_PARTNER_POSITION')}}
 const where={ownerId:owner,...(id?{id}:{}),...(pos?{OR:[{createdAt:{lt:pos.at}},{createdAt:pos.at,id:{lt:pos.id}}]}:{})},res=await db.buyerPartnerSheets.findMany({where,select:card,orderBy:[{createdAt:'desc'},{id:'desc'}],take:id?1:limit+1})
 if(id&&!res.length)throw issue(404,'PARTNER_SHEET_NOT_FOUND');const rows=res.slice(0,limit),end=rows.at(-1),collectionIds=rows.flatMap(s=>s.collectionId?[s.collectionId]:[]),existing=new Set((await db.collections.findMany({where:{id:{in:collectionIds},userId:owner},select:{id:true}})).map(r=>r.id));return {ownerId:owner,rows:rows.map(s=>{const entry=projected(s);return s.collectionId&&!existing.has(s.collectionId)&&entry.status==='active'?{...entry,status:'source_unavailable'}:entry}),next:res.length>limit&&end?Buffer.from(JSON.stringify([1,owner,end.id,end.createdAt.toISOString()])).toString('base64url'):null}
}
export async function readPartner(token:unknown){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw issue(404,'PARTNER_SHEET_UNAVAILABLE')
 return db.$transaction(async tx=>{
  const s=await tx.buyerPartnerSheets.findFirst({where:{linkToken:token,revokedAt:null,expiresAt:{gt:new Date()}},select:{source:true,collectionId:true,ownerId:true,showPrices:true,expiresAt:true,members:{select:{memberId:true,productId:true},take:100,orderBy:{productId:'asc'}}}});if(!s||!['wishlist','collection'].includes(s.source)||s.source==='collection'&&(!s.collectionId||!await tx.collections.findFirst({where:{id:s.collectionId!,userId:s.ownerId},select:{id:true}})))throw issue(404,'PARTNER_SHEET_UNAVAILABLE')
  const memberIds=s.members.map(x=>x.memberId),where={id:{in:memberIds},product:{isActive:true,isApproved:true}},sel={id:true,product:savedProduct}
  const records=s.source==='wishlist'?await tx.wishlists.findMany({where:{...where,buyerId:s.ownerId},select:sel}):await tx.collectionItems.findMany({where:{...where,collectionId:s.collectionId!},select:sel})
  const exact=new Map(s.members.map(m=>[m.memberId,m.productId]));const items=records.filter(r=>exact.get(r.id)===r.product.id).map(r=>{const g=savedListing(r.product);return {productId:g.productId,name:g.name,image:g.image,moq:g.moq,purchasingUnit:g.purchasingUnit,requiresVariant:g.requiresVariant,...(s.showPrices?{minimumQuote:g.minimumQuote,quoteState:g.quoteState}:{})}}).sort((a,b)=>a.productId.localeCompare(b.productId))
  return {audience:'anyone_with_link',readOnly:true,expiresAt:s.expiresAt,showPrices:s.showPrices,items}
 })
}

export async function selectedPartnerLink(owner:string,id:string){
 if(!idOk(id))throw issue(400,'EXACT_GRANT_REQUIRED')
 return db.$transaction(async tx=>{
  const s=await tx.buyerPartnerSheets.findFirst({where:{id,ownerId:owner},select:{...card,linkToken:true}});if(!s)throw issue(404,'PARTNER_SHEET_NOT_FOUND')
  const state=projected(s).status,sourceOk=!s.collectionId||!!await tx.collections.findFirst({where:{id:s.collectionId,userId:owner},select:{id:true}}),currentStatus=state==='active'&&!sourceOk?'source_unavailable':state
  return {ownerId:owner,sheetId:s.id,currentStatus,expiresAt:s.expiresAt,linkToken:currentStatus==='active'?s.linkToken:null,readOnly:true}
 })
}
