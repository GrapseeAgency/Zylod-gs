import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { LINKED_ACCOUNTS_LIMIT,parseLinkedAccounts,serializeLinkedAccounts } from '@/lib/user-settings'
import { randomUUID } from 'node:crypto'
import { ProfileIntegrityError } from '@/lib/profile-identity'

/** Both linked contact handle entry points use the same ownership and
 * compare-and-set transaction; a settings race cannot lose another entry. */
export async function mutateLinkedAccount(userId:string,action:{type:'add';provider:'facebook'|'google'|'whatsapp'|'instagram';handle:string}|{type:'remove';id:string}){
  try{
    return await db.$transaction(async tx=>{
      const current=await tx.userSettings.findUnique({where:{userId},select:{id:true,linkedAccounts:true}})
      const accounts=parseLinkedAccounts(current?.linkedAccounts)
      let next:typeof accounts
      let provider:string
      if(action.type==='add'){
        if(accounts.length>=LINKED_ACCOUNTS_LIMIT)throw new ProfileIntegrityError('Linked account limit reached')
        if(accounts.some(a=>a.provider===action.provider&&a.handle===action.handle))throw new ProfileIntegrityError('This contact handle is already linked')
        next=[...accounts,{id:randomUUID(),provider:action.provider,handle:action.handle,linkedAt:new Date().toISOString()}]
        provider=action.provider
      }else{
        const entry=accounts.find(a=>a.id===action.id)
        if(!current||!entry)throw new ProfileIntegrityError('Linked account not found',404)
        provider=entry.provider
        next=accounts.filter(a=>a.id!==action.id)
      }
      const value=serializeLinkedAccounts(next)
      let settingsId:string
      if(current){
        const changed=await tx.userSettings.updateMany({where:{id:current.id,userId,linkedAccounts:current.linkedAccounts},data:{linkedAccounts:value}})
        if(changed.count!==1)throw new ProfileIntegrityError('Contact settings changed; reload and retry')
        settingsId=current.id
      }else{
        const row=await tx.userSettings.create({data:{userId,linkedAccounts:value}})
        settingsId=row.id
      }
      await tx.auditLogs.create({data:{actorId:userId,action:'user_settings_updated',entityType:'userSettings',entityId:settingsId,
        metadata:JSON.stringify({keys:['linkedAccounts'],linkedAccountAction:action.type==='add'?'linked':'unlinked',provider})}})
      return next
    })
  }catch(error){
    if(error instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034','P2028'].includes(error.code))throw new ProfileIntegrityError('Contact settings changed; reload and retry')
    throw error
  }
}
