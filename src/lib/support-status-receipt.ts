import { Prisma } from '@prisma/client'

type Rail='buyer'|'seller'
type TicketStatus={id:string;status:string;updatedAt:Date;resolvedAt?:Date|null;assignedTo?:string|null}
export type SupportStatusReceipt={ticketId:string;fromStatus:string;status:string;changed:boolean;updatedAt:string;resolvedAt?:string|null}
const scopeFor=(rail:Rail)=>rail==='buyer'
  ? {action:'buyer_support_status_recorded',entityType:'supportTickets'}
  : {action:'seller_support_status_recorded',entityType:'sellerSupportTickets'}

export class SupportStatusConflict extends Error {
  constructor(message:string,readonly existingTicketId:string|null=null){super(message)}
}

export async function existingSupportStatus(tx:Prisma.TransactionClient,rail:Rail,actorId:string,ticketId:string,key:string,hash:string){
  const scope=scopeFor(rail)
  const rows=await tx.$queryRaw<Array<{entityId:string|null;metadata:string|null}>>(Prisma.sql`
    SELECT entityId,metadata FROM auditLogs WHERE actorId=${actorId} AND action=${scope.action} AND entityType=${scope.entityType}
      AND entityId=${ticketId}
      AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.statusRequestKey')=${key}
  `)
  if(!rows.length)return null
  if(rows.length!==1)throw new SupportStatusConflict('Earlier status decision evidence is ambiguous. Review the actual ticket.',ticketId)
  let saved:{statusReceiptVersion?:number;statusRequestKey?:string;statusRequestHash?:string;statusReceipt?:SupportStatusReceipt}
  try{saved=JSON.parse(rows[0].metadata||'')}catch{throw new SupportStatusConflict('Earlier status decision evidence is unavailable. Review the actual ticket.',ticketId)}
  const receipt=saved?.statusReceipt
  if(saved?.statusReceiptVersion!==1||saved?.statusRequestKey!==key||!receipt||receipt.ticketId!==ticketId||
    typeof receipt.fromStatus!=='string'||typeof receipt.status!=='string'||typeof receipt.changed!=='boolean'||typeof receipt.updatedAt!=='string')
    throw new SupportStatusConflict('Earlier status decision evidence is unavailable. Review the actual ticket.',ticketId)
  if(saved.statusRequestHash!==hash)throw new SupportStatusConflict('This key already records a different status decision. Use a new key for a deliberate new decision.',ticketId)
  return receipt
}

/** Record actual state/assignment changes, and an optional explicit receipt
 * even for a true no-op. Earlier unkeyed history is not inferred. */
export async function recordSupportStatus(tx:Prisma.TransactionClient,rail:Rail,actorId:string,before:TicketStatus,after:TicketStatus,
  changed:boolean,key:string|null,hash:string|null){
  if(!changed&&(!key||!hash))return null
  const receipt:SupportStatusReceipt={ticketId:after.id,fromStatus:before.status,status:after.status,changed,updatedAt:after.updatedAt.toISOString(),
    ...(rail==='seller'?{resolvedAt:after.resolvedAt?.toISOString()??null}:{})}
  await tx.auditLogs.create({data:{actorId,...scopeFor(rail),entityId:after.id,metadata:JSON.stringify({
    ...receipt,
    ...(rail==='buyer'?{previousAssignedTo:before.assignedTo??null,assignedTo:after.assignedTo??null}:{}),
    ...(key&&hash?{statusReceiptVersion:1,statusRequestKey:key,statusRequestHash:hash,statusReceipt:receipt}:{})
  })}})
  return key&&hash?receipt:null
}
