import {createHash,randomUUID} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
import {savedProduct} from './saved-product-projection'
import {savedListing} from './buyer-saved-register'
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const idOk=(s:unknown):s is string=>typeof s==='string'&&!!s&&s.length<=190
const code=(status:number,c:string)=>new CurationError(status,c)
export class CurationError extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
type Tx=Prisma.TransactionClient
const core={id:true,name:true,description:true,privacy:true,coverColor:true,updatedAt:true,createdAt:true} as const
type Core=Prisma.collectionsGetPayload<{select:typeof core}>
function cursor(owner:string,scope:string,id:string,at:Date){return Buffer.from(JSON.stringify([1,owner,scope,id,at.toISOString()])).toString('base64url')}
function decode(raw:string|null,owner:string,scope:string){if(raw===null)return null;try{if(!/^[A-Za-z0-9_-]{1,1200}$/.test(raw))throw Error();const a=JSON.parse(Buffer.from(raw,'base64url').toString('utf8')),at=new Date(a[4]);if(!Array.isArray(a)||a.length!==5||a[0]!==1||a[1]!==owner||a[2]!==scope||!idOk(a[3])||a[4]!==at.toISOString())throw Error();return {id:a[3] as string,at}}catch{throw code(400,'INVALID_COLLECTION_POSITION')}}
async function projected(tx:Tx,owner:string,c:Core){
 const hash=createHash('sha256').update(JSON.stringify([1,owner,c.id,c.name,c.description,c.privacy,c.coverColor,c.updatedAt.toISOString()]));let after='',count=0
 for(;;){const batch=await tx.collectionItems.findMany({where:{collectionId:c.id,...(after?{id:{gt:after}}:{})},select:{id:true,productId:true},orderBy:{id:'asc'},take:128});for(const r of batch){hash.update(JSON.stringify([r.id,r.productId]));after=r.id;count++}if(batch.length<128)break}
 return {...c,recordCount:count,revision:hash.digest('hex'),publiclyListedConfirmed:false}
}
export async function collectionWindow(owner:string,q:URLSearchParams){
 if([...q.keys()].some(k=>!['id','after','limit','memberId'].includes(k)||q.getAll(k).length!==1))throw code(400,'INVALID_COLLECTION_QUERY')
 const id=q.get('id'),member=q.get('memberId'),limit=Number(q.get('limit')??20);if(!Number.isSafeInteger(limit)||limit<1||limit>50||id!==null&&!idOk(id)||member!==null&&(!id||!idOk(member)||q.has('after')||q.has('limit')))throw code(400,'INVALID_COLLECTION_QUERY')
 const pos=decode(q.get('after'),owner,id?'members:'+id:'collections')
 return db.$transaction(async tx=>{
  if(!id){
   const [totalMatching,window]=await Promise.all([tx.collections.count({where:{userId:owner}}),tx.collections.findMany({where:{userId:owner,...(pos?{OR:[{updatedAt:{lt:pos.at}},{updatedAt:pos.at,id:{lt:pos.id}}]}:{})},select:{...core,_count:{select:{items:true}}},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:limit+1})])
   const out=window.slice(0,limit),last=out.at(-1);return {ownerId:owner,scope:'owned_collections',totalMatching,rows:out.map(({_count,...c})=>({...c,recordCount:_count.items})),next:window.length>limit&&last?cursor(owner,'collections',last.id,last.updatedAt):null}
  }
  const c=await tx.collections.findFirst({where:{id,userId:owner},select:core});if(!c)throw code(404,'COLLECTION_NOT_FOUND')
  const summary=await projected(tx,owner,c),items=await tx.collectionItems.findMany({where:{collectionId:id,...(member?{id:member}:{}),...(pos?{OR:[{addedAt:{lt:pos.at}},{addedAt:pos.at,id:{lt:pos.id}}]}:{})},select:{id:true,addedAt:true,product:savedProduct},orderBy:[{addedAt:'desc'},{id:'desc'}],take:member?1:limit+1})
  if(member&&!items.length)throw code(404,'COLLECTION_MEMBER_NOT_FOUND')
  const out=items.slice(0,limit),last=out.at(-1);return {ownerId:owner,scope:'owned_collection_members',collection:summary,totalMatching:summary.recordCount,rows:out.map(r=>({id:r.id,addedAt:r.addedAt,product:savedListing(r.product)})),next:items.length>limit&&last?cursor(owner,'members:'+id,last.id,last.addedAt):null}
 })
}
const keys=(b:Record<string,unknown>,fields:string[])=>Object.keys(b).sort().join('|')===fields.sort().join('|')
export type Change={ownerId:string;action:'create'|'edit'|'delete'|'add'|'remove';collectionId:string|null;revision:string|null;name?:string;description?:string|null;productIds?:string[];memberId?:string}
export function parseChange(v:unknown):Change{
 if(!v||typeof v!=='object'||Array.isArray(v))throw code(422,'EXACT_COLLECTION_REVIEW_REQUIRED')
 const b=v as Record<string,unknown>,basic=['ownerId','action','collectionId','revision'],a=b.action
 if(!idOk(b.ownerId)||!['create','edit','delete','add','remove'].includes(a as string)||(a==='create'?(b.collectionId!==null||b.revision!==null):(!idOk(b.collectionId)||typeof b.revision!=='string'||!(/^[a-f0-9]{64}$/).test(b.revision))))throw code(422,'EXACT_COLLECTION_REVIEW_REQUIRED')
 const out:Change={ownerId:b.ownerId,action:a as Change['action'],collectionId:b.collectionId as string|null,revision:b.revision as string|null}
 if(a==='create'||a==='edit'){
  if(!keys(b,[...basic,'name','description'])||typeof b.name!=='string'||!b.name.trim()||[...b.name.trim()].length>50||b.description!==null&&(typeof b.description!=='string'||[...b.description.trim()].length>200))throw code(422,'COLLECTION_NAME_OR_DESCRIPTION_INVALID')
  return {...out,name:b.name.trim(),description:typeof b.description==='string'?b.description.trim()||null:null}
 }
 if(a==='add'){if(!keys(b,[...basic,'productIds'])||!Array.isArray(b.productIds)||!b.productIds.length||b.productIds.length>100||!b.productIds.every(idOk)||new Set(b.productIds).size!==b.productIds.length)throw code(422,'EXACT_SELECTED_PRODUCTS_REQUIRED');return {...out,productIds:[...b.productIds].sort()}}
 if(a==='remove'){if(!keys(b,[...basic,'memberId'])||!idOk(b.memberId))throw code(422,'EXACT_SELECTED_MEMBER_REQUIRED');return {...out,memberId:b.memberId}}
 if(!keys(b,basic))throw code(422,'EXACT_COLLECTION_REVIEW_REQUIRED');return out
}
const filed='private_collection_change_filed',entityType='buyer_collection_change',receiptId=(owner:string,key:string)=>'original-collection-'+digest([1,owner,key])
export async function collectionReceipt(owner:string,key:string,tx:Tx=db,hash?:string){
 const row=await tx.auditLogs.findFirst({where:{id:receiptId(owner,key),actorId:owner,action:filed,entityType},select:{metadata:true}});if(!row)throw code(404,'COLLECTION_ORIGINAL_NOT_FOUND')
 const r=JSON.parse(row.metadata??'null');if(!r||r.ownerId!==owner||hash&&r.intentHash!==hash)throw code(409,'ORIGINAL_COLLECTION_REVIEW_DIFFERS');return r
}
export async function fileCollection(owner:string,change:Change,key:string){
 if(change.ownerId!==owner)throw code(409,'ACCOUNT_CHANGED')
 const hash=digest(change),release=await acquireCheckoutKey(owner,key)
 try{return await checkoutTransaction(true,async tx=>{
  let prior;try{prior=await collectionReceipt(owner,key,tx,hash)}catch(e){if(!(e instanceof CurationError)||e.status!==404)throw e}if(prior)return {data:prior,created:false}
  let id=change.collectionId,affected=0
  if(change.action==='create'){id=randomUUID();await tx.collections.create({data:{id,userId:owner,name:change.name!,description:change.description,privacy:'PRIVATE'}})}
  else{
   const c=await tx.collections.findFirst({where:{id:id!,userId:owner},select:core});if(!c)throw code(404,'COLLECTION_NOT_FOUND')
   const current=await projected(tx,owner,c);if(current.revision!==change.revision)throw code(409,'REVIEWED_COLLECTION_CHANGED')
   if(change.action==='edit'){await tx.collections.update({where:{id:c.id},data:{name:change.name!,description:change.description}})}
   if(change.action==='delete'){affected=current.recordCount;await tx.collections.delete({where:{id:c.id}})}
   if(change.action==='add'){
    const ids=change.productIds!;const products=await tx.products.count({where:{id:{in:ids},isActive:true,isApproved:true}});if(products!==ids.length)throw code(409,'SELECTED_PRODUCT_UNAVAILABLE')
    const already=new Set((await tx.collectionItems.findMany({where:{collectionId:c.id,productId:{in:ids}},select:{productId:true}})).map(r=>r.productId)),fresh=ids.filter(x=>!already.has(x))
    if(fresh.length){await tx.collectionItems.createMany({data:fresh.map(productId=>({collectionId:c.id,productId}))});await tx.collections.update({where:{id:c.id},data:{updatedAt:new Date()}})}affected=fresh.length
   }
   if(change.action==='remove'){const removed=await tx.collectionItems.deleteMany({where:{id:change.memberId,collectionId:c.id}});if(removed.count!==1)throw code(409,'REVIEWED_COLLECTION_MEMBER_CHANGED');affected=1;await tx.collections.update({where:{id:c.id},data:{updatedAt:new Date()}})}
  }
  const c=change.action==='delete'?null:await tx.collections.findUniqueOrThrow({where:{id:id!},select:core}),now=new Date(),receipt={ownerId:owner,collectionId:id,action:change.action,intentHash:hash,privacyAtFiling:c?.privacy??null,affectedMembers:affected,recordCountAfter:c?await tx.collectionItems.count({where:{collectionId:id!}}):0,filedAt:now.toISOString(),shareLinkIssued:false,orderCreated:false}
  await tx.auditLogs.create({data:{id:receiptId(owner,key),actorId:owner,action:filed,entityType,entityId:id,metadata:JSON.stringify(receipt),createdAt:now}});return {data:receipt,created:true}
 })}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')return {data:await collectionReceipt(owner,key,db,hash),created:false};throw e}finally{release()}
}
