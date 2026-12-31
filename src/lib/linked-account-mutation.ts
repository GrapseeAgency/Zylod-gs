import { Prisma,type contactHandleFilings } from '@prisma/client'
import { createHash,randomUUID } from 'node:crypto'
import { z } from 'zod'
import { db } from './db'
import { LINKED_ACCOUNTS_LIMIT,readContactStorage } from './user-settings'
import { ProfileIntegrityError } from './profile-identity'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'

type Tx=Prisma.TransactionClient
const provider=z.enum(['facebook','google','whatsapp','instagram'])
const base=z.object({ownerId:z.string().min(1).max(180),expected:z.object({revision:z.number().int().min(0),snapshot:z.string().regex(/^[0-9a-f]{64}$/)}).strict(),acknowledgeContactOnly:z.literal(true)}).strict()
export const reviewedHandle=z.discriminatedUnion('action',[base.extend({action:z.literal('add'),provider,handle:z.string().trim().min(1).max(100)}).strict(),base.extend({action:z.literal('remove'),entryId:z.string().min(1).max(180)}).strict()])
type Reviewed=z.infer<typeof reviewedHandle>
type Action={type:'add';provider:z.infer<typeof provider>;handle:string}|{type:'remove';id:string}
export const handleEffects={selfDeclaredContactOnly:true,providerIdentityVerified:false,providerSignInLinked:false,providerDisconnectAvailable:false,alternateLoginProven:false,publicContactPublication:false} as const
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
async function source(tx:Tx,userId:string){
 const row=await tx.userSettings.findUnique({where:{userId},select:{id:true,linkedAccounts:true}})
 const parsed=readContactStorage(row?.linkedAccounts)
 const latest=await tx.contactHandleFilings.findFirst({where:{userId},orderBy:{revision:'desc'},select:{revision:true}})
 const history=!latest&&row?await tx.auditLogs.findFirst({where:{actorId:userId,action:'user_settings_updated',entityType:'userSettings',entityId:row.id,metadata:{contains:'"linkedAccountAction":'}},select:{id:true}}):null
 const basis={revision:latest?.revision??0,snapshot:hash(JSON.stringify([userId,row?.linkedAccounts??null]))}
 const view={ownerId:userId,accounts:parsed.indexed.map(v=>v.entry),configured:!!(latest||history||parsed.indexed.length),source:parsed.unreadable?'unreadable_storage':latest?'owner_edited':parsed.indexed.length?'stored_handles':history?'historical_edit':'not_recorded',unreadableEntryCount:parsed.unreadableEntryCount,storageReadable:!parsed.unreadable,remainingCapacity:parsed.unreadable?0:Math.max(0,LINKED_ACCOUNTS_LIMIT-parsed.rows.length),basis,effects:handleEffects}
 return {row,parsed,basis,view}
}
export const viewContactHandles=async(tx:Tx,id:string)=>(await source(tx,id)).view
const receipt=(r:contactHandleFilings)=>({id:r.id,ownerId:r.userId,action:r.action,entryId:r.entryId,provider:r.provider,revision:r.revision,filedAt:r.filedAt.toISOString(),source:'owner_contact_handle_change',effects:handleEffects})
export async function originalHandle(tx:Tx,id:string,k:string){const r=await tx.contactHandleFilings.findUnique({where:{userId_requestKey:{userId:id,requestKey:k}}});if(!r)throw new ProfileIntegrityError('No original contact edit was found.',404,'CONTACT_ORIGINAL_NOT_FOUND');return receipt(r)}
function change(id:string,reviewed:Reviewed){if(id!==reviewed.ownerId)throw new ProfileIntegrityError('Account changed.',409,'ACCOUNT_CHANGED')
 return reviewed.action==='add'?{type:'add',provider:reviewed.provider,handle:reviewed.handle} as const:{type:'remove',id:reviewed.entryId} as const}
async function commit(id:string,act:Action,k:string|null,cmd?:Reviewed){
 const digest=cmd?hash(JSON.stringify([id,cmd.expected.revision,cmd.expected.snapshot,act])):null
 async function old(tx:Tx){if(!k)return null;const r=await tx.contactHandleFilings.findUnique({where:{userId_requestKey:{userId:id,requestKey:k}}});if(!r)return null;if(r.intentDigest!==digest)throw new ProfileIntegrityError('This key belongs to a different edit.',409,'CONTACT_INTENT_CHANGED');return {created:false,data:receipt(r)}}
 try{return await checkoutTransaction(true,async tx=>{
  const prior=await old(tx);if(prior)return prior
  const {row,parsed,basis}=await source(tx,id)
  if(cmd&&(basis.revision!==cmd.expected.revision||basis.snapshot!==cmd.expected.snapshot))throw new ProfileIntegrityError('The reviewed list changed.',409,'REVIEWED_CONTACTS_CHANGED')
  if(parsed.unreadable)throw new ProfileIntegrityError('Existing contact settings cannot be read. No entries were overwritten.',409,'CONTACT_STORAGE_UNREADABLE')
  let entryId:string,kind:string;const rows=[...parsed.rows]
  if(act.type==='add'){
   if(rows.length>=LINKED_ACCOUNTS_LIMIT)throw new ProfileIntegrityError('Contact handle limit reached.',409,'CONTACT_LIMIT_REACHED')
   if(parsed.indexed.some(v=>v.entry.provider===act.provider&&v.entry.handle===act.handle))throw new ProfileIntegrityError('Contact handle already saved.',409,'CONTACT_ALREADY_SAVED')
   entryId=randomUUID();kind=act.provider;rows.push({id:entryId,provider:kind,handle:act.handle,linkedAt:new Date().toISOString()})
  }else{
   const match=parsed.indexed.find(v=>v.entry.id===act.id);if(!match)throw new ProfileIntegrityError('Contact handle not found.',404,'CONTACT_NOT_FOUND')
   if(!match.entry.removable)throw new ProfileIntegrityError('Recorded identity is ambiguous.',409,'AMBIGUOUS_CONTACT_ENTRY')
   entryId=act.id;kind=match.entry.provider;rows.splice(match.index,1)
  }
  const raw=JSON.stringify(rows);let settingsId:string
  if(row){const res=await tx.userSettings.updateMany({where:{id:row.id,userId:id,linkedAccounts:row.linkedAccounts},data:{linkedAccounts:raw}});if(res.count!==1)throw new ProfileIntegrityError('Contact settings changed.',409,'REVIEWED_CONTACTS_CHANGED');settingsId=row.id}
  else settingsId=(await tx.userSettings.create({data:{userId:id,linkedAccounts:raw},select:{id:true}})).id
  const r=await tx.contactHandleFilings.create({data:{userId:id,requestKey:k,intentDigest:digest,action:act.type,entryId,provider:kind,revision:basis.revision+1}})
  await tx.auditLogs.create({data:{actorId:id,action:'user_settings_updated',entityType:'userSettings',entityId:settingsId,metadata:JSON.stringify({keys:['linkedAccounts'],linkedAccountAction:act.type==='add'?'linked':'unlinked',provider:kind})}})
  return {created:true,data:receipt(r),accounts:readContactStorage(raw).indexed.map(v=>v.entry)}
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e;const prior=await db.$transaction(old);if(prior)return prior;throw new ProfileIntegrityError('Contact settings changed.',409,'REVIEWED_CONTACTS_CHANGED')}
}
export const fileHandle=(id:string,k:string,c:Reviewed)=>commit(id,change(id,c),k,c)
export async function mutateLinkedAccount(id:string,a:Action){const out=await commit(id,a,null);if(!('accounts' in out))throw new Error('Missing contact results');return out.accounts}
