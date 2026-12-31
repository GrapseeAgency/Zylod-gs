import {Prisma,type accountAppearanceFilings} from '@prisma/client'
import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
const options={theme:['system','light','dark'],language:['bn','en']} as const
type Field=keyof typeof options
const sources=['platform_default','legacy_unattributed','legacy_explicit','owner_selected'] as const
type Source=typeof sources[number]
type State={value:string;source:Source;revision:number}
type Tx=Prisma.TransactionClient
type Review={ownerId:string;expected:State;value:string}
class Problem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const valueAllowed=(f:Field,v:unknown):v is string=>typeof v==='string'&&options[f].some(x=>x===v)
function exact(v:unknown,keys:string[]):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))}
function parseReview(f:Field,b:unknown):Review{
 if(!exact(b,['ownerId','expected','value'])||typeof b.ownerId!=='string'||!b.ownerId||b.ownerId.length>180||!exact(b.expected,['value','source','revision'])||!valueAllowed(f,b.value))throw new Problem(400,'INVALID_APPEARANCE_REVIEW')
 const {value,source,revision}=b.expected
 if(typeof value!=='string'||value.length>80||!sources.some(s=>s===source)||typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<0||revision>2147483646)throw new Problem(400,'INVALID_APPEARANCE_REVIEW')
 return {ownerId:b.ownerId,expected:{value,source:source as Source,revision},value:b.value}
}
const same=(x:State,y:State)=>x.value===y.value&&x.revision===y.revision&&x.source===y.source
// Old writers audited a *single* explicit field using this exact serialized shape.
// Same-timestamp disagreement, malformed/imported metadata, or a changed value
// is not evidence. Evaluate only this owner, this settings row and this field.
async function evidence(tx:Tx,ownerId:string,f:Field):Promise<State>{
 const row=await tx.userSettings.findUnique({where:{userId:ownerId},select:{id:true,theme:true,language:true}})
 const active=await tx.accountAppearanceFilings.findFirst({where:{userId:ownerId,field:f},orderBy:{revision:'desc'},select:{chosenValue:true,revision:true}})
 const def=options[f][0],value=row?.[f]??def
 if(active)return {value,source:row&&active.chosenValue===value?'owner_selected':'legacy_unattributed',revision:active.revision}
 if(!row)return {value,source:'platform_default',revision:0}
 const meta=(v:string)=>JSON.stringify({keys:[f],[f]:v})
 const where={actorId:ownerId,action:'user_settings_updated',entityType:'userSettings',entityId:row.id,metadata:{in:options[f].map(meta)}}
 const latest=await tx.auditLogs.findFirst({where,orderBy:{createdAt:'desc'},select:{createdAt:true}})
 if(latest&&valueAllowed(f,value)){
  const tied=await tx.auditLogs.groupBy({by:['metadata'],where:{...where,createdAt:latest.createdAt}})
  if(tied.length===1&&tied[0].metadata===meta(value))return {value,source:'legacy_explicit',revision:0}
 }
 return {value,source:value===def?'platform_default':'legacy_unattributed',revision:0}
}
const projection=(id:string,f:Field,s:State)=>({ownerId:id,field:f,[f]:s.value,value:s.value,source:s.source,revision:s.revision,configured:s.source==='owner_selected'||s.source==='legacy_explicit'})
const previous=(r:accountAppearanceFilings):State=>({value:r.previousValue,source:r.previousSource as Source,revision:r.previousRevision})
const receipt=(r:accountAppearanceFilings)=>({id:r.id,ownerId:r.userId,field:r.field,source:'account_appearance_choice',expected:previous(r),result:{value:r.chosenValue,source:'owner_selected',revision:r.revision},filedAt:r.filedAt.toISOString(),devicePreferenceChanged:false})
const original=(tx:Tx,id:string,f:Field,k:string)=>tx.accountAppearanceFilings.findUnique({where:{userId_field_requestKey:{userId:id,field:f,requestKey:k}}})
async function store(id:string,f:Field,k:string|null,want:string,review:Review|null){
 if(review&&review.ownerId!==id)throw new Problem(409,'ACCOUNT_CHANGED')
 async function readOld(tx:Tx){if(!k||!review)return null;const r=await original(tx,id,f,k);if(!r)return null
  if(want!==r.chosenValue||!same(previous(r),review.expected))throw new Problem(409,'APPEARANCE_INTENT_CHANGED')
  return {created:false,data:receipt(r)}}
 try{return await checkoutTransaction(!!k,async tx=>{
  const old=await readOld(tx);if(old)return old
  const current=await evidence(tx,id,f);if(review&&!same(current,review.expected))throw new Problem(409,'REVIEWED_APPEARANCE_CHANGED')
  const row=await tx.userSettings.upsert({where:{userId:id},create:{userId:id,[f]:want},update:{[f]:want}})
  const next={value:want,source:'owner_selected',revision:current.revision+1} satisfies State
  const saved=await tx.accountAppearanceFilings.create({data:{userId:id,field:f,requestKey:k,previousValue:current.value,previousSource:current.source,previousRevision:current.revision,chosenValue:want,revision:next.revision}})
  await tx.auditLogs.create({data:{actorId:id,action:'user_settings_updated',entityType:'userSettings',entityId:row.id,metadata:JSON.stringify({keys:[f],[f]:want})}})
  return {created:true,data:k?receipt(saved):projection(id,f,next)}
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  const r=await db.$transaction(readOld);if(r)return r;throw e}
}
function keyFor(r:Request){const k=r.headers.get('Idempotency-Key');if(k!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(k))throw new Problem(400,'INVALID_APPEARANCE_KEY');return k}
function failure(e:unknown){return e instanceof Problem?json({error:e.code,code:e.code},e.status):json({error:'The account choice could not be confirmed.',code:'APPEARANCE_UNAVAILABLE'},503)}
async function actor(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new Problem(401,'SIGN_IN_REQUIRED');if(r.nextUrl.searchParams.size)throw new Problem(400,'INVALID_APPEARANCE_QUERY');return a.user.id}
export async function readAppearance(r:NextRequest,f:Field){try{
 const id=await actor(r),k=keyFor(r),limit=checkRateLimit(r,'profile-'+f,30,60_000);if(!limit.ok)return rateLimitResponse(limit)
 const data=await db.$transaction(async tx=>{if(!k)return projection(id,f,await evidence(tx,id,f));const saved=await original(tx,id,f,k);if(!saved)throw new Problem(404,'APPEARANCE_FILING_NOT_FOUND');return receipt(saved)})
 return json({success:true,data})
}catch(e){return failure(e)}}
export async function writeAppearance(r:NextRequest,f:Field){try{
 const id=await actor(r),k=keyFor(r),limit=checkRateLimit(r,'profile-'+f+'-write',30,60_000);if(!limit.ok)return rateLimitResponse(limit)
 const body:unknown=await r.json().catch(()=>null)
 if(k){const review=parseReview(f,body),result=await store(id,f,k,review.value,review);return json({success:true,...result},result.created?201:200)}
 if(!exact(body,[f])||!valueAllowed(f,body[f]))throw new Problem(400,'INVALID_APPEARANCE_CHOICE')
 const result=await store(id,f,null,body[f],null);return json({success:true,data:result.data})
}catch(e){return failure(e)}}
