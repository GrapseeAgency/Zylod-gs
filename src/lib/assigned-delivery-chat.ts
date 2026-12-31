import type {Prisma} from '@prisma/client'
import {z} from 'zod'
import {terminalDeliveryStatuses} from '@/lib/delivery-position'
type Tx=Pick<Prisma.TransactionClient,'subOrders'|'deliveryAssignments'|'deliveryMessageThreads'|'deliveryThreadMessages'>
export type Party={id:string;role:'buyer'|'driver'}
const id=z.string().trim().min(1).max(160)
export const messageCommand=z.object({subOrderId:id,expectedAssignmentId:id,text:z.string().trim().min(1).max(1600)}).strict()
type Cmd=z.infer<typeof messageCommand>
export class ChatProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export function messageKey(k:string|null,required:boolean){if(k===null&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new ChatProblem(400,'INVALID_MESSAGE_KEY');return k}
async function shipment(tx:Tx,p:Party,order:string,sub:string){
 if(!id.safeParse(sub).success)throw new ChatProblem(400,'SHIPMENT_REQUIRED')
 const s=await tx.subOrders.findFirst({where:{id:sub,orderId:order,...(p.role==='buyer'?{order:{buyerId:p.id}}:{deliveryAssignments:{some:{driverId:p.id}}})},select:{id:true,orderId:true,status:true,order:{select:{buyerId:true}}}})
 if(!s)throw new ChatProblem(404,'SHIPMENT_NOT_FOUND')
 return s
}
type Ship=Awaited<ReturnType<typeof shipment>>
const assignmentSelect={id:true,driverId:true,status:true,assignedAt:true} as const
async function context(tx:Tx,p:Party,s:Ship,wanted:string|null){
 const live=await tx.deliveryAssignments.findMany({where:{subOrderId:s.id,status:'active'},select:assignmentSelect,take:2})
 const a=wanted?await tx.deliveryAssignments.findFirst({where:{subOrderId:s.id,id:wanted,...(p.role==='driver'?{driverId:p.id}:{})},select:assignmentSelect}):
   (live.length===1&&(p.role==='buyer'||live[0].driverId===p.id)?live[0]:null)
 if(wanted&&!a)throw new ChatProblem(404,'DELIVERY_ASSIGNMENT_NOT_FOUND')
 const reason=terminalDeliveryStatuses.includes(s.status)?'shipment_closed':live.length>1?'assignment_ambiguous':!a?'no_current_assignment':live.length!==1||live[0].id!==a.id?'assignment_closed':'active'
 return {a,reason,canSend:reason==='active'}
}
function visible(p:Party,s:Ship){return {orderId:s.orderId,subOrderId:s.id,buyerId:s.order.buyerId,...(p.role==='driver'?{driverId:p.id}:{})}}
const safeMessage={id:true,threadId:true,senderRole:true,text:true,sentAt:true} as const
type Message=Prisma.deliveryThreadMessagesGetPayload<{select:typeof safeMessage}>
function view(m:Message,orderId:string,subOrderId:string,assignmentId:string){return {id:m.id,conversationId:m.threadId,orderId,subOrderId,assignmentId,senderRole:m.senderRole,text:m.text,sentAt:m.sentAt.toISOString(),acknowledgement:'recorded',readAt:null}}
function anchor(raw:string|null,scope:string){
 if(raw===null)return null
 try{if(raw.length>1000)throw Error();const c=JSON.parse(Buffer.from(raw,'base64url').toString('utf8')),at=new Date(c.at)
  if(c.v!==1||c.scope!==scope||c.at!==at.toISOString()||!id.safeParse(c.id).success)throw Error();return {at,id:c.id as string}}
 catch{throw new ChatProblem(400,'INVALID_CHAT_PAGE')}
}
function cursor(scope:string,at:Date,id:string){return Buffer.from(JSON.stringify({v:1,scope,at:at.toISOString(),id})).toString('base64url')}
export async function chatRead(tx:Tx,p:Party,order:string,q:URLSearchParams,key:string|null){
 if(['subOrderId','assignmentId','view','cursor','limit'].some(k=>q.getAll(k).length>1))throw new ChatProblem(400,'INVALID_CHAT_QUERY')
 const sub=q.get('subOrderId')??'',want=q.get('assignmentId'),mode=q.get('view')??'conversation',limitRaw=q.get('limit')??'25'
 if(!['conversation','history'].includes(mode)||!/^\d{1,2}$/.test(limitRaw)||+limitRaw<1||+limitRaw>50||want!==null&&!id.safeParse(want).success)throw new ChatProblem(400,'INVALID_CHAT_QUERY')
 const s=await shipment(tx,p,order,sub),limit=+limitRaw
 if(key){
  if(mode==='history'||q.has('cursor'))throw new ChatProblem(400,'INVALID_CHAT_QUERY')
  const m=await tx.deliveryThreadMessages.findFirst({where:{senderId:p.id,requestKey:key,thread:{...visible(p,s),...(want?{assignmentId:want}:{})}},select:{...safeMessage,thread:{select:{assignmentId:true}}}})
  if(!m)throw new ChatProblem(404,'DELIVERY_MESSAGE_NOT_FOUND');return view(m,order,sub,m.thread.assignmentId)
 }
 if(mode==='history'){
  if(want)throw new ChatProblem(400,'INVALID_CHAT_QUERY')
  const scope='history:'+JSON.stringify([p.id,order,sub]),at=anchor(q.get('cursor'),scope)
  const rows=await tx.deliveryMessageThreads.findMany({where:{...visible(p,s),...(at?{OR:[{createdAt:{lt:at.at}},{createdAt:at.at,id:{lt:at.id}}]}:{})},
    select:{id:true,assignmentId:true,createdAt:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:limit+1})
  const page=rows.slice(0,limit),last=page.at(-1)
  return {orderId:order,subOrderId:sub,items:page.map(t=>({conversationId:t.id,assignmentId:t.assignmentId,startedAt:t.createdAt.toISOString()})),nextCursor:rows.length>limit&&last?cursor(scope,last.createdAt,last.id):null}
 }
 const {a,reason,canSend}=await context(tx,p,s,want),thread=a?await tx.deliveryMessageThreads.findFirst({where:{...visible(p,s),assignmentId:a.id,driverId:a.driverId},select:{id:true}}):null
 const scope='messages:'+JSON.stringify([p.id,order,sub,a?.id??null]),at=anchor(q.get('cursor'),scope)
 const rows=thread?await tx.deliveryThreadMessages.findMany({where:{threadId:thread.id,...(at?{OR:[{sentAt:{lt:at.at}},{sentAt:at.at,id:{lt:at.id}}]}:{})},select:safeMessage,orderBy:[{sentAt:'desc'},{id:'desc'}],take:limit+1}):[]
 const page=rows.slice(0,limit),last=page.at(-1)
 return {orderId:order,subOrderId:sub,assignmentId:a?.id??null,conversationId:thread?.id??null,shipmentStatus:s.status,viewerRole:p.role,capabilities:{canSend,canAttach:false,reason},
  messages:page.map(m=>view(m,order,sub,a!.id)),nextCursor:rows.length>limit&&last?cursor(scope,last.sentAt,last.id):null}
}
export async function existingMessage(tx:Tx,p:Party,order:string,key:string,v:Cmd){
 const old=await tx.deliveryThreadMessages.findUnique({where:{senderId_requestKey:{senderId:p.id,requestKey:key}},select:{...safeMessage,thread:{select:{orderId:true,subOrderId:true,assignmentId:true,buyerId:true,driverId:true}}}})
 if(!old)return null
 const s=await shipment(tx,p,order,v.subOrderId),t=old.thread
 if(t.orderId!==order||t.subOrderId!==s.id||t.buyerId!==s.order.buyerId||(p.role==='driver'&&t.driverId!==p.id)||t.assignmentId!==v.expectedAssignmentId||old.text!==v.text)throw new ChatProblem(409,'MESSAGE_INTENT_CHANGED')
 return {created:false,data:view(old,order,s.id,t.assignmentId)}
}
export async function chatFile(tx:Tx,p:Party,order:string,key:string,v:Cmd){
 const prev=await existingMessage(tx,p,order,key,v);if(prev)return prev
 const s=await shipment(tx,p,order,v.subOrderId),{a,canSend}=await context(tx,p,s,v.expectedAssignmentId)
 if(!a||!canSend)throw new ChatProblem(409,'DELIVERY_ASSIGNMENT_CHANGED')
 const t=await tx.deliveryMessageThreads.upsert({where:{assignmentId:a.id},create:{assignmentId:a.id,orderId:order,subOrderId:s.id,buyerId:s.order.buyerId,driverId:a.driverId},update:{},select:{id:true,orderId:true,subOrderId:true,driverId:true,buyerId:true}})
 if(t.driverId!==a.driverId||t.buyerId!==s.order.buyerId||t.orderId!==order||t.subOrderId!==s.id)throw new ChatProblem(409,'DELIVERY_ASSIGNMENT_CHANGED')
 const m=await tx.deliveryThreadMessages.create({data:{threadId:t.id,senderId:p.id,senderRole:p.role,requestKey:key,text:v.text},select:safeMessage})
 return {created:true,data:view(m,order,s.id,a.id)}
}
