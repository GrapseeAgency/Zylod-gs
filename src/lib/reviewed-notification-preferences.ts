import {Prisma,type notificationPreferenceFilings} from '@prisma/client'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
type Tx=Prisma.TransactionClient
export const booleans=['pushOrderUpdates','pushPromotions','pushPriceDrops','pushBackInStock','pushDelivery','pushChat','pushSystem','emailOrderUpdates','emailPromotions','emailPriceDrops','emailBackInStock','emailDelivery','digestEnabled','mentionNotify','inAppPromotions'] as const
export const names=[...booleans,'notificationSound','quietHours'] as const
type Name=typeof names[number]
export const promotionKeys=['pushPromotions','emailPromotions','inAppPromotions'] as const
const isPromo=(s:string)=>promotionKeys.some(k=>k===s)
export const soundChoices=['default','chime','silent','vibrate']
type Quiet={enabled:boolean;start:string|null;end:string|null;timeZone:string|null}
type V=boolean|string|Quiet
type Source='platform_default'|'legacy_record_unattributed'|'owner_reviewed'
type Field={value:V;source:Source;revision:number}
type Changes=Partial<Record<Name,{expected:Field;value:V}>>
type Decisions=Partial<Record<typeof promotionKeys[number],'opt_in'|'opt_out'>>
type Command={ownerId:string;changes:Changes;promotionDecisions:Decisions}
const defaults=Object.fromEntries(booleans.map(k=>[k,!isPromo(k)&&k!=='digestEnabled'])) as Record<typeof booleans[number],boolean>
export class PreferenceProblem extends Error{constructor(readonly status:number,readonly code:string,readonly fields:string[]=[]){super(code)}}
const problem=(field:string)=>new PreferenceProblem(422,'INVALID_PREFERENCE_CHANGE',[field])
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const exact=(x:Record<string,unknown>,keys:readonly string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const strictTime=(s:unknown)=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)
function val(k:Name,x:unknown,writing:boolean):V{
 if(k==='quietHours'){
  if(!object(x)||!exact(x,['enabled','start','end','timeZone'])||typeof x.enabled!=='boolean'||[x.start,x.end,x.timeZone].some(a=>a!==null&&(typeof a!=='string'||a.length>100)))throw problem(k)
  if(writing){const empty=x.start===null&&x.end===null&&x.timeZone===null
   if(!empty&&(!strictTime(x.start)||!strictTime(x.end)||x.start===x.end||x.timeZone!=='Asia/Dhaka')||empty&&x.enabled)throw problem(k)}
  return {enabled:x.enabled,start:x.start as string|null,end:x.end as string|null,timeZone:x.timeZone as string|null}
 }
 if(k==='notificationSound'){if(typeof x!=='string'||x.length>120||writing&&!soundChoices.includes(x))throw problem(k);return x}
 if(typeof x!=='boolean')throw problem(k);return x
}
export function keyOf(v:string|null,need=false){if(v===null&&!need)return null;if(!v)throw new PreferenceProblem(428,'ORIGINAL_PREFERENCE_KEY_REQUIRED');if(!/^[A-Za-z0-9_-]{16,100}$/.test(v))throw new PreferenceProblem(400,'INVALID_PREFERENCE_KEY');return v}
async function boundedJson(req:Request){
 const len=req.headers.get('content-length');if(len&&Number(len)>32768)throw new PreferenceProblem(413,'PREFERENCE_REVIEW_TOO_LARGE')
 const reader=req.body?.getReader();if(!reader)throw problem('body');const chunks:Uint8Array[]=[];let size=0
 try{while(true){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>32768){await reader.cancel();throw new PreferenceProblem(413,'PREFERENCE_REVIEW_TOO_LARGE')}chunks.push(n.value)}}finally{reader.releaseLock()}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown}catch{throw problem('body')}
}
export async function parseCommand(req:Request):Promise<Command>{
 const v=await boundedJson(req);if(!object(v)||!exact(v,['ownerId','changes','promotionDecisions'])||typeof v.ownerId!=='string'||v.ownerId.length>180||!v.ownerId||!object(v.changes)||!object(v.promotionDecisions))throw problem('body')
 const keys=Object.keys(v.changes);if(!keys.length||keys.some(k=>!names.some(t=>t===k)))throw problem('changes')
 const requested=Object.keys(v.promotionDecisions);if(requested.some(k=>!isPromo(k)||!keys.includes(k))||keys.some(k=>isPromo(k)&&!requested.includes(k)))throw new PreferenceProblem(422,'SEPARATE_PROMOTION_DECISIONS_REQUIRED')
 const changes:Changes={},promotionDecisions:Decisions={}
 for(const k of names){if(!Object.hasOwn(v.changes,k))continue;const c=v.changes[k]
  if(!object(c)||!exact(c,['expected','value'])||!object(c.expected)||!exact(c.expected,['value','source','revision']))throw problem(k)
  const r=c.expected.revision,s=c.expected.source;if(typeof r!=='number'||!Number.isSafeInteger(r)||r<0||r>2147483646||!['platform_default','legacy_record_unattributed','owner_reviewed'].includes(s as string))throw problem(k)
  const prev:Field={value:val(k,c.expected.value,false),source:s as Source,revision:r},next=val(k,c.value,true)
  if(s==='owner_reviewed'&&JSON.stringify(prev.value)===JSON.stringify(next))throw new PreferenceProblem(422,'NO_CHANGE_TO_REVIEWED_FIELD',[k])
  if(isPromo(k)){const decision=next===true?'opt_in':'opt_out';if(v.promotionDecisions[k]!==decision)throw new PreferenceProblem(422,'SEPARATE_PROMOTION_DECISIONS_REQUIRED',[k]);promotionDecisions[k as typeof promotionKeys[number]]=decision}
  changes[k]={expected:prev,value:next}
 }
 return {ownerId:v.ownerId,changes,promotionDecisions}
}
export async function view(tx:Tx,ownerId:string){
 const [row,chosen]=await Promise.all([tx.notificationPreferences.findUnique({where:{userId:ownerId}}),tx.notificationPreferenceChoices.findMany({where:{userId:ownerId}})])
 const tracked=new Map(chosen.map(c=>[c.field,c])),fields={} as Record<Name,Field>,flat:Record<string,unknown>={},legacyPromotionalValues:Record<string,boolean>={}
 for(const k of names){
  const raw:V=k==='quietHours'?{enabled:row?.quietHoursEnabled??false,start:row?.quietHoursStart??null,end:row?.quietHoursEnd??null,timeZone:row?.quietHoursZone??null}:k==='notificationSound'?row?.notificationSound??'default':row?.[k]??defaults[k]
  const v=tracked.get(k),explicit=!!v&&v.valueJson===JSON.stringify(raw)
  const source:Source=explicit?'owner_reviewed':!row||row.reviewedDefaults&&!v?'platform_default':'legacy_record_unattributed'
  if(isPromo(k)&&source==='legacy_record_unattributed')legacyPromotionalValues[k]=raw===true
  const value=isPromo(k)&&!explicit?false:raw;fields[k]={value,source,revision:v?.revision??0}
  if(k==='quietHours'){const q=value as Quiet;Object.assign(flat,{quietHoursEnabled:q.enabled,quietHoursStart:q.start,quietHoursEnd:q.end,quietHoursZone:q.timeZone})}else flat[k]=value
 }
 return {...flat,ownerId,accountRecordExists:!!row,source:!row?'platform_defaults':chosen.length?'reviewed_account_record':'legacy_account_record',fields,legacyPromotionalValues,soundChoices,quietHoursZones:['Asia/Dhaka'],delivery:{settingsOnly:true,devicePermissionConfirmed:false,pushDeliveryConfirmed:false,emailDeliveryConfirmed:false,quietSchedulerConfirmed:false,soundPlaybackConfirmed:false,newsletterEnrollmentChanged:false}}
}
const original=(r:notificationPreferenceFilings)=>({id:r.id,ownerId:r.userId,source:'owner_reviewed_notification_preferences',changes:JSON.parse(r.changesJson) as Changes,promotionDecisions:JSON.parse(r.promotionsJson) as Decisions,results:JSON.parse(r.resultsJson) as Partial<Record<Name,Field>>,filedAt:r.filedAt.toISOString(),deliveryConfirmed:false,newsletterEnrollmentChanged:false})
export async function recall(tx:Tx,userId:string,requestKey:string){const r=await tx.notificationPreferenceFilings.findUnique({where:{userId_requestKey:{userId,requestKey}}});if(!r)throw new PreferenceProblem(404,'PREFERENCE_FILING_NOT_FOUND');return original(r)}
export async function file(userId:string,requestKey:string,cmd:Command){if(cmd.ownerId!==userId)throw new PreferenceProblem(409,'ACCOUNT_CHANGED')
 const changesJson=JSON.stringify(cmd.changes),promotionsJson=JSON.stringify(cmd.promotionDecisions),keys=Object.keys(cmd.changes) as Name[]
 async function earlier(tx:Tx){const r=await tx.notificationPreferenceFilings.findUnique({where:{userId_requestKey:{userId,requestKey}}});if(!r)return null;if(r.changesJson!==changesJson||r.promotionsJson!==promotionsJson)throw new PreferenceProblem(409,'PREFERENCE_INTENT_CHANGED');return {created:false,data:original(r)}}
 try{return await checkoutTransaction(true,async tx=>{
  const first=await earlier(tx);if(first)return first;const state=await view(tx,userId)
  const stale=keys.filter(k=>JSON.stringify(state.fields[k])!==JSON.stringify(cmd.changes[k]!.expected))
  if(stale.length)throw new PreferenceProblem(409,'REVIEWED_PREFERENCES_CHANGED',stale)
  const changes:Record<string,unknown>={},results:Partial<Record<Name,Field>>={}
  for(const k of keys){const next=cmd.changes[k]!.value
   if(k==='quietHours'){const q=next as Quiet;Object.assign(changes,{quietHoursEnabled:q.enabled,quietHoursStart:q.start,quietHoursEnd:q.end,quietHoursZone:q.timeZone})}else changes[k]=next
   const version=state.fields[k].revision+1
   await tx.notificationPreferenceChoices.upsert({where:{userId_field:{userId,field:k}},create:{userId,field:k,valueJson:JSON.stringify(next),revision:version},update:{valueJson:JSON.stringify(next),revision:version,chosenAt:new Date()}})
   results[k]={value:next,source:'owner_reviewed',revision:version}
  }
  await tx.notificationPreferences.upsert({where:{userId},create:{userId,reviewedDefaults:true,...changes},update:changes})
  const r=await tx.notificationPreferenceFilings.create({data:{userId,requestKey,changesJson,promotionsJson,resultsJson:JSON.stringify(results)}});return {created:true,data:original(r)}
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  const r=await db.$transaction(earlier);if(r)return r;throw e}
}
