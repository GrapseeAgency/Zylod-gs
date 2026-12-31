import {Prisma,type displayPrivacyFilings} from '@prisma/client'
import {z} from 'zod'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
export const fields=['profileVisibility','showEmail','showPhone'] as const
type Field=typeof fields[number]
const sources=['platform_default','legacy_unattributed','legacy_explicit','owner_selected'] as const
type State={value:boolean|string;source:typeof sources[number];revision:number}
type Tx=Prisma.TransactionClient
const def={profileVisibility:'public',showEmail:false,showPhone:false} as const
export const effects={settingsOnly:true,publicContactPublication:false,storefrontDirectorySuppression:false,searchIndexSuppression:false,loginMethodsChanged:false} as const
export class PrivacyProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const schema=z.object({ownerId:z.string().min(1).max(180),field:z.enum(fields),expected:z.object({value:z.union([z.string().max(150),z.boolean()]),source:z.enum(sources),revision:z.number().int().min(0).max(2147483646)}).strict(),value:z.union([z.boolean(),z.enum(['public','buyers','private'])]),acknowledgePreferenceOnly:z.literal(true)}).strict()
type Cmd=z.infer<typeof schema>
export const parse=(raw:unknown)=>{const p=schema.safeParse(raw);if(!p.success)throw new PrivacyProblem(400,'INVALID_DISPLAY_PRIVACY_REVIEW');const c=p.data
 if(c.field==='profileVisibility'?(typeof c.value!=='string'||typeof c.expected.value!=='string'):(typeof c.value!=='boolean'||typeof c.expected.value!=='boolean'))throw new PrivacyProblem(400,'INVALID_DISPLAY_PRIVACY_REVIEW')
 return c}
const stable=(s:State)=>JSON.stringify({value:s.value,source:s.source,revision:s.revision})
// The legacy privacy writer audited all targeted values. Inspect only those
// three settings (never associated handles or contact values) and don't turn
// an unrelated row or a tied, contradictory decision into owner consent.
async function legacyChoices(tx:Tx,ownerId:string,rowId:string){
 const evidence=new Map<Field,{at:number;values:Set<unknown>}>()
 let anchor:{at:Date;id:string}|null=null
 while(evidence.size!==fields.length||!anchor||[...evidence.values()].some(v=>v.at===anchor!.at.getTime())){
  const rows: {id:string;metadata:string|null;createdAt:Date}[]=await tx.auditLogs.findMany({where:{actorId:ownerId,entityType:'userSettings',entityId:rowId,action:'user_settings_updated',AND:[{OR:fields.map(k=>({metadata:{contains:'"'+k+'":'}}))},...anchor?[{OR:[{createdAt:{lt:anchor.at}},{createdAt:anchor.at,id:{lt:anchor.id}}]}]:[]]},orderBy:[{createdAt:'desc'},{id:'desc'}],take:64,select:{id:true,metadata:true,createdAt:true}})
  for(const r of rows){let m;try{m=JSON.parse(r.metadata??'null')}catch{continue}
   if(!m||!Array.isArray(m.keys)||!m.keys.length||new Set(m.keys).size!==m.keys.length||m.keys.some((k:unknown)=>!fields.includes(k as Field))||Object.keys(m).length!==m.keys.length+1)continue
   for(const k of m.keys as Field[]){const v=m[k];if(k==='profileVisibility'?!['public','buyers','private'].includes(v):typeof v!=='boolean')continue
    const at=r.createdAt.getTime(),old=evidence.get(k);if(!old)evidence.set(k,{at,values:new Set([v])});else if(old.at===at)old.values.add(v)}
  }
  if(rows.length<64)break;const last=rows.at(-1)!;anchor={at:last.createdAt,id:last.id}
 }
 return evidence
}
export async function view(tx:Tx,ownerId:string){
 const row=await tx.userSettings.findUnique({where:{userId:ownerId},select:{id:true,profileVisibility:true,showEmail:true,showPhone:true}})
 const latest=await Promise.all(fields.map(field=>tx.displayPrivacyFilings.findFirst({where:{userId:ownerId,field},orderBy:{revision:'desc'},select:{chosenJson:true,revision:true}})))
 const historic=row&&latest.some(v=>!v)?await legacyChoices(tx,ownerId,row.id):new Map<Field,{at:number;values:Set<unknown>}>()
 const result={} as Record<Field,State>
 fields.forEach((k,i)=>{const v=row?.[k]??def[k],c=latest[i],h=historic.get(k),chosen=c?.chosenJson===JSON.stringify(v)&&!!row
  result[k]={value:v,source:c?(chosen?'owner_selected':'legacy_unattributed'):h?.values.size===1&&h.values.has(v)?'legacy_explicit':v===def[k]?'platform_default':'legacy_unattributed',revision:c?.revision??0}
 })
 return {ownerId,fields:result,profileVisibility:result.profileVisibility.value,showEmail:result.showEmail.value,showPhone:result.showPhone.value,configured:fields.some(k=>['legacy_explicit','owner_selected'].includes(result[k].source)),effects}
}
const stored=(r:displayPrivacyFilings)=>({id:r.id,ownerId:r.userId,field:r.field,expected:JSON.parse(r.expectedJson) as State,result:{value:JSON.parse(r.chosenJson) as string|boolean,source:'owner_selected',revision:r.revision},filedAt:r.filedAt.toISOString(),source:'owner_display_privacy_preference',effects})
export const original=async(tx:Tx,id:string,k:string)=>{const r=await tx.displayPrivacyFilings.findUnique({where:{userId_requestKey:{userId:id,requestKey:k}}});if(!r)throw new PrivacyProblem(404,'DISPLAY_PRIVACY_ORIGINAL_NOT_FOUND');return stored(r)}
export async function file(id:string,k:string,c:Cmd){if(id!==c.ownerId)throw new PrivacyProblem(409,'ACCOUNT_CHANGED')
 const expected=stable(c.expected),chosen=JSON.stringify(c.value)
 async function old(tx:Tx){const row=await tx.displayPrivacyFilings.findUnique({where:{userId_requestKey:{userId:id,requestKey:k}}});if(!row)return null;if(row.field!==c.field||row.expectedJson!==expected||row.chosenJson!==chosen)throw new PrivacyProblem(409,'DISPLAY_PRIVACY_INTENT_CHANGED');return {created:false,data:stored(row)}}
 try{return await checkoutTransaction(true,async tx=>{const prior=await old(tx);if(prior)return prior;const basis=(await view(tx,id)).fields[c.field];if(stable(basis)!==expected)throw new PrivacyProblem(409,'REVIEWED_DISPLAY_PRIVACY_CHANGED')
  const row=await tx.userSettings.upsert({where:{userId:id},create:{userId:id,[c.field]:c.value},update:{[c.field]:c.value}})
  const found=await tx.displayPrivacyFilings.create({data:{userId:id,requestKey:k,field:c.field,expectedJson:expected,chosenJson:chosen,revision:basis.revision+1}})
  await tx.auditLogs.create({data:{actorId:id,action:'user_settings_updated',entityType:'userSettings',entityId:row.id,metadata:JSON.stringify({keys:[c.field],[c.field]:c.value})}})
  return {created:true,data:stored(found)}
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e;const r=await db.$transaction(old);if(r)return r;throw e}
}
