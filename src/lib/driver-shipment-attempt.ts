import type {Prisma} from '@prisma/client'
import {z} from 'zod'
type Tx=Pick<Prisma.TransactionClient,'driverShipmentAttempts'|'deliveryAssignments'|'subOrders'|'auditLogs'>
export type AttemptParty={id:string;role:'buyer'|'driver'}
export class AttemptProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const id=z.string().trim().min(1).max(160)
export const reasons=['receiving_site_closed','recipient_unavailable','site_access_unavailable','address_not_located','other_unspecified'] as const
const time=z.string().datetime({offset:true}).refine(t=>Number.isFinite(new Date(t).getTime()))
export const attemptCommand=z.object({subOrderId:id,expectedAssignmentId:id,reason:z.enum(reasons),attemptedAt:time}).strict()
type Cmd=z.infer<typeof attemptCommand>
const meta={id:true,orderId:true,subOrderId:true,assignmentId:true,reason:true,attemptedAt:true,filedAt:true} as const
type Entry=Prisma.driverShipmentAttemptsGetPayload<{select:typeof meta}>
const view=(x:Entry)=>({...x,attemptedAt:x.attemptedAt.toISOString(),filedAt:x.filedAt.toISOString(),source:'assigned_driver_report',carrierVerified:false,buyerAcknowledged:false,feeAssessed:false,rescheduled:false})
export function attemptKey(k:string|null,required:boolean){if(k===null&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new AttemptProblem(400,'INVALID_ATTEMPT_KEY');return k}
async function selectShipment(tx:Tx,p:AttemptParty,order:string,sub:string){
 if(!id.safeParse(sub).success)throw new AttemptProblem(400,'SHIPMENT_REQUIRED')
 const s=await tx.subOrders.findFirst({where:{id:sub,orderId:order,...(p.role==='buyer'?{order:{buyerId:p.id}}:{deliveryAssignments:{some:{driverId:p.id}}})},select:{id:true,status:true,order:{select:{buyerId:true}}}})
 if(!s)throw new AttemptProblem(404,'SHIPMENT_NOT_FOUND');return s
}
async function active(tx:Tx,p:AttemptParty,s:{id:string;status:string}){
 if(p.role!=='driver'||s.status!=='shipped')return null
 const rows=await tx.deliveryAssignments.findMany({where:{subOrderId:s.id,status:'active'},select:{id:true,driverId:true,assignedAt:true},take:2})
 return rows.length===1&&rows[0].driverId===p.id?rows[0]:null
}
function anchor(raw:string|null,scope:string){
 if(raw===null)return null
 try{if(raw.length>1600)throw Error();const c=JSON.parse(Buffer.from(raw,'base64url').toString()),at=new Date(c.at)
  if(c.v!==1||c.scope!==scope||c.at!==at.toISOString()||!id.safeParse(c.id).success)throw Error();return {at,id:c.id as string}}
 catch{throw new AttemptProblem(400,'INVALID_ATTEMPT_PAGE')}
}
export async function attemptsRead(tx:Tx,p:AttemptParty,order:string,q:URLSearchParams,k:string|null){
 if(['subOrderId','cursor','limit'].some(x=>q.getAll(x).length>1))throw new AttemptProblem(400,'INVALID_ATTEMPT_QUERY')
 const sub=q.get('subOrderId')??'',s=await selectShipment(tx,p,order,sub),where={orderId:order,subOrderId:sub,buyerId:s.order.buyerId,...(p.role==='driver'?{driverId:p.id}:{})}
 if(k){
  if(p.role!=='driver')throw new AttemptProblem(403,'DRIVER_FILING_ONLY')
  if(q.has('cursor')||q.has('limit'))throw new AttemptProblem(400,'INVALID_ATTEMPT_QUERY')
  const r=await tx.driverShipmentAttempts.findFirst({where:{...where,requestKey:k},select:meta});if(!r)throw new AttemptProblem(404,'ATTEMPT_FILING_NOT_FOUND')
  return view(r)
 }
 const limitRaw=q.get('limit')??'25';if(!/^\d{1,2}$/.test(limitRaw)||+limitRaw<1||+limitRaw>50)throw new AttemptProblem(400,'INVALID_ATTEMPT_PAGE')
 const limit=+limitRaw,scope=JSON.stringify([p.id,order,sub]),at=anchor(q.get('cursor'),scope)
 const rs=await tx.driverShipmentAttempts.findMany({where:{...where,...(at?{OR:[{filedAt:{lt:at.at}},{filedAt:at.at,id:{lt:at.id}}]}:{})},select:meta,orderBy:[{filedAt:'desc'},{id:'desc'}],take:limit+1})
 const items=rs.slice(0,limit),last=items.at(-1),a=await active(tx,p,s)
 return {orderId:order,subOrderId:sub,shipmentStatus:s.status,viewerRole:p.role,assignmentId:a?.id??null,
  capabilities:{canFile:!!a,reason:p.role==='buyer'?'driver_only':s.status!=='shipped'?'shipment_not_in_transit':a?'eligible':'inactive_assignment'},reasonCodes:[...reasons],
  attempts:items.map(view),nextCursor:rs.length>limit&&last?Buffer.from(JSON.stringify({v:1,scope,at:last.filedAt.toISOString(),id:last.id})).toString('base64url'):null}
}
export async function priorAttempt(tx:Tx,p:AttemptParty,order:string,key:string,cmd:Cmd){
 if(p.role!=='driver')throw new AttemptProblem(403,'DRIVER_FILING_ONLY')
 const s=await selectShipment(tx,p,order,cmd.subOrderId),r=await tx.driverShipmentAttempts.findUnique({where:{driverId_requestKey:{driverId:p.id,requestKey:key}},select:{...meta,buyerId:true}})
 if(!r)return null
 if(r.orderId!==order||r.subOrderId!==cmd.subOrderId||r.buyerId!==s.order.buyerId||r.assignmentId!==cmd.expectedAssignmentId||r.reason!==cmd.reason||r.attemptedAt.getTime()!==new Date(cmd.attemptedAt).getTime())throw new AttemptProblem(409,'ATTEMPT_INTENT_CHANGED')
 // Project explicitly: the stored buyer and driver IDs never form part of this DTO.
 const {buyerId:scopeOwner,...entry}=r;void scopeOwner;return {created:false,data:view(entry)}
}
export async function fileAttempt(tx:Tx,p:AttemptParty,order:string,key:string,cmd:Cmd){
 const prior=await priorAttempt(tx,p,order,key,cmd);if(prior)return prior
 const s=await selectShipment(tx,p,order,cmd.subOrderId),a=await active(tx,p,s),at=new Date(cmd.attemptedAt)
 if(!a||a.id!==cmd.expectedAssignmentId)throw new AttemptProblem(409,'DELIVERY_ASSIGNMENT_CHANGED')
 if(at.getTime()<a.assignedAt.getTime()||at.getTime()>Date.now())throw new AttemptProblem(422,'ATTEMPT_TIME_OUTSIDE_ASSIGNMENT')
 const existing=await tx.driverShipmentAttempts.findUnique({where:{assignmentId_attemptedAt:{assignmentId:a.id,attemptedAt:at}},select:{id:true}})
 if(existing)throw new AttemptProblem(409,'ATTEMPT_TIME_ALREADY_FILED')
 const r=await tx.driverShipmentAttempts.create({data:{orderId:order,subOrderId:s.id,buyerId:s.order.buyerId,assignmentId:a.id,driverId:p.id,requestKey:key,reason:cmd.reason,attemptedAt:at},select:meta})
 await tx.auditLogs.create({data:{actorId:p.id,action:'driver_reported_missed_delivery_attempt',entityType:'driverShipmentAttempts',entityId:r.id,metadata:JSON.stringify({orderId:order,subOrderId:s.id,assignmentId:a.id})}})
 return {created:true,data:view(r)}
}
