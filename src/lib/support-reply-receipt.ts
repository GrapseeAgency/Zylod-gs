import { Prisma } from '@prisma/client'
import { broadcastToRoom } from './realtime-broadcast'

type Rail = 'buyer' | 'seller'
type Message = {id:string;ticketId:string;createdAt:Date}
export type SupportReplyReceipt = {id:string;ticketId:string;status:string;createdAt:string}
const scopeFor=(rail:Rail)=>rail==='buyer'
  ? {action:'buyer_support_reply_created',entityType:'supportTicketMessages'}
  : {action:'seller_support_reply_created',entityType:'sellerSupportMessages'}

export class SupportReplyConflict extends Error {
  constructor(message:string,readonly existingMessageId:string|null=null){super(message)}
}

export async function existingSupportReply(tx:Prisma.TransactionClient,rail:Rail,actorId:string,ticketId:string,key:string,hash:string){
  const scope=scopeFor(rail)
  const rows=await tx.$queryRaw<Array<{entityId:string|null;metadata:string|null}>>(Prisma.sql`
    SELECT entityId,metadata FROM auditLogs WHERE actorId=${actorId} AND action=${scope.action} AND entityType=${scope.entityType}
      AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.ticketId')=${ticketId}
      AND json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.replyRequestKey')=${key}
  `)
  if(!rows.length)return null
  if(rows.length!==1)throw new SupportReplyConflict('Earlier reply evidence is ambiguous. Review the actual conversation.')
  let saved:{replyReceiptVersion?:number;replyRequestKey?:string;replyRequestHash?:string;replyReceipt?:SupportReplyReceipt}
  try{saved=JSON.parse(rows[0].metadata||'')}catch{throw new SupportReplyConflict('Earlier reply evidence is unavailable. Review the actual conversation.')}
  const receipt=saved?.replyReceipt
  if(saved?.replyReceiptVersion!==1||saved?.replyRequestKey!==key||!receipt||receipt.id!==rows[0].entityId||
      typeof receipt.id!=='string'||!receipt.id||receipt.ticketId!==ticketId||
      typeof receipt.status!=='string'||typeof receipt.createdAt!=='string')
    throw new SupportReplyConflict('Earlier reply evidence is unavailable. Review the actual conversation.')
  if(saved.replyRequestHash!==hash)throw new SupportReplyConflict('This reply key already records a different message. Use a new key for a deliberately new reply.',receipt.id)
  return receipt
}

/** Only explicit retries need a new audit receipt. The message row itself
 * remains the actual conversation. Do not copy its body or attachments into
 * the receipt or infer equivalence from older unkeyed messages. */
export async function recordSupportReply(tx:Prisma.TransactionClient,rail:Rail,actorId:string,message:Message,status:string,key:string|null,hash:string|null){
  if(!key||!hash)return null
  const receipt:SupportReplyReceipt={id:message.id,ticketId:message.ticketId,status,createdAt:message.createdAt.toISOString()}
  await tx.auditLogs.create({data:{actorId,...scopeFor(rail),entityId:message.id,metadata:JSON.stringify({
    ticketId:message.ticketId,replyReceiptVersion:1,replyRequestKey:key,replyRequestHash:hash,replyReceipt:receipt,
  })}})
  return receipt
}

/** System notices already persist regardless of marketing preferences.
 * Keep their existing payload and only broadcast a committed real row. */
export async function recordSupportNotice(tx:Prisma.TransactionClient,notice:{
  userId:string;title:string;body:string;relatedEntityId:string;
}){return tx.notifications.create({data:{...notice,type:'system',isRead:false}})}
export function publishSupportNotice(n:Awaited<ReturnType<typeof recordSupportNotice>>){
  void broadcastToRoom(`user:${n.userId}`,'notification:new',{id:n.id,type:n.type,title:n.title,message:n.body,
    isRead:n.isRead,relatedId:n.relatedEntityId,relatedShipmentId:n.relatedShipmentId,relatedPaymentId:n.relatedPaymentId,timestamp:n.createdAt.toISOString()})
}
