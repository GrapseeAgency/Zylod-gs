import type {Prisma} from '@prisma/client'
import {z} from 'zod'
type Tx=Pick<Prisma.TransactionClient,'driverWindowOffers'|'buyerWindowBookings'|'driverWindowSchedule'|'subOrders'|'deliveryAssignments'|'auditLogs'>
export type WindowActor={id:string;role:'buyer'|'driver'}
export class WindowProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const id=z.string().trim().min(1).max(160),rev=z.number().int().positive(),date=z.string().datetime({offset:true}).refine(v=>Number.isFinite(new Date(v).getTime()))
export const windowCommand=z.discriminatedUnion('action',[
 z.object({action:z.literal('offer'),subOrderId:id,expectedAssignmentId:id,startsAt:date,endsAt:date}).strict(),
 z.object({action:z.literal('book'),subOrderId:id,expectedAssignmentId:id,offerId:id,offerRevision:rev,previousBookingId:id.nullable()}).strict(),
 z.object({action:z.literal('withdraw_offer'),subOrderId:id,expectedAssignmentId:id,offerId:id,offerRevision:rev}).strict(),
])
type Cmd=z.infer<typeof windowCommand>
const yes=()=>process.env.ZYLOD_DRIVER_WINDOWS_ENABLED==='1'
export function windowKey(k:string|null,required:boolean){if(k===null&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new WindowProblem(400,'INVALID_WINDOW_KEY');return k}
async function shipment(tx:Tx,p:WindowActor,order:string,sub:string){
 if(!id.safeParse(sub).success)throw new WindowProblem(400,'SHIPMENT_REQUIRED')
 const s=await tx.subOrders.findFirst({where:{id:sub,orderId:order,...(p.role==='buyer'?{order:{buyerId:p.id}}:{deliveryAssignments:{some:{driverId:p.id}}})},select:{id:true,orderId:true,status:true,order:{select:{buyerId:true}}}})
 if(!s)throw new WindowProblem(404,'SHIPMENT_NOT_FOUND');return s
}
type Ship=Awaited<ReturnType<typeof shipment>>
async function live(tx:Tx,s:Pick<Ship,'id'|'status'>){
 if(s.status!=='shipped')return null
 const rows=await tx.deliveryAssignments.findMany({where:{subOrderId:s.id,status:'active'},select:{id:true,driverId:true},take:2});return rows.length===1?rows[0]:null
}
const offerMeta={id:true,orderId:true,subOrderId:true,assignmentId:true,startsAt:true,endsAt:true,createdAt:true,revision:true,status:true} as const
const bookMeta={id:true,orderId:true,subOrderId:true,assignmentId:true,offerId:true,offerRevision:true,replacesBookingId:true,startsAt:true,endsAt:true,filedAt:true} as const
type O=Prisma.driverWindowOffersGetPayload<{select:typeof offerMeta}>
type B=Prisma.buyerWindowBookingsGetPayload<{select:typeof bookMeta}>
const dates=(o:{startsAt:Date;endsAt:Date})=>({startsAt:o.startsAt.toISOString(),endsAt:o.endsAt.toISOString()})
const offerOriginal=(o:O)=>({kind:'offer',id:o.id,orderId:o.orderId,subOrderId:o.subOrderId,assignmentId:o.assignmentId,...dates(o),offeredAt:o.createdAt.toISOString(),offeredRevision:1,source:'assigned_driver_offer',feeQuote:null,collectionAuthorized:false})
const booking=(b:B)=>({kind:'booking',...b,...dates(b),filedAt:b.filedAt.toISOString(),source:'buyer_accepted_driver_window',confirmation:'recorded_with_assigned_driver',externalCarrierConfirmed:false,deliveryGuaranteed:false,feeQuote:null,collectionAuthorized:false})
async function pointers(tx:Tx,s:Ship){
 const at=await tx.driverWindowSchedule.findUnique({where:{subOrderId:s.id},select:{bookingId:true,assignmentId:true}})
 const b=at&&await tx.buyerWindowBookings.findFirst({where:{id:at.bookingId,orderId:s.orderId,subOrderId:s.id,buyerId:s.order.buyerId},select:bookMeta})
 return {at,b}
}
// Capacity is an internal driver's time, not an outside carrier inventory. A historical pointer
// for a delivered shipment or replaced assignment is never evidence of an ongoing commitment.
async function busy(tx:Tx,driver:string,sub:string,start:Date,end:Date){
 const candidates=await tx.driverWindowSchedule.findMany({where:{driverId:driver,subOrderId:{not:sub},startsAt:{lt:end},endsAt:{gt:start}},select:{subOrderId:true,assignmentId:true},take:101})
 if(candidates.length===101)return true // fail closed without unbounded work
 if(!candidates.length)return false
 const ids=candidates.map(c=>c.subOrderId)
 const active=await tx.deliveryAssignments.findMany({where:{subOrderId:{in:ids},status:'active',subOrder:{status:'shipped'}},select:{id:true,subOrderId:true,driverId:true}})
 return candidates.some(c=>active.some(a=>a.id===c.assignmentId&&a.subOrderId===c.subOrderId&&a.driverId===driver))
}
async function old(tx:Tx,p:WindowActor,s:Ship,k:string,cmd?:Cmd){
 if(p.role==='buyer'){
  if(cmd&&cmd.action!=='book')throw new WindowProblem(403,'DRIVER_OFFER_ONLY')
  const r=await tx.buyerWindowBookings.findUnique({where:{buyerId_requestKey:{buyerId:p.id,requestKey:k}},select:bookMeta});if(!r)return null
  if(r.orderId!==s.orderId||r.subOrderId!==s.id){if(!cmd)return null;throw new WindowProblem(409,'WINDOW_INTENT_CHANGED')}
  if(cmd&&(r.assignmentId!==cmd.expectedAssignmentId||r.offerId!==cmd.offerId||r.offerRevision!==cmd.offerRevision||r.replacesBookingId!==cmd.previousBookingId))throw new WindowProblem(409,'WINDOW_INTENT_CHANGED')
  return {created:false,data:booking(r)}
 }
 if(cmd&&cmd.action!=='offer')throw new WindowProblem(403,'BUYER_BOOKING_ONLY')
 const r=await tx.driverWindowOffers.findUnique({where:{driverId_requestKey:{driverId:p.id,requestKey:k}},select:{...offerMeta,buyerId:true}});if(!r)return null
 if(r.orderId!==s.orderId||r.subOrderId!==s.id||r.buyerId!==s.order.buyerId){if(!cmd)return null;throw new WindowProblem(409,'WINDOW_INTENT_CHANGED')}
 if(cmd&&(r.assignmentId!==cmd.expectedAssignmentId||r.startsAt.getTime()!==new Date(cmd.startsAt).getTime()||r.endsAt.getTime()!==new Date(cmd.endsAt).getTime()))throw new WindowProblem(409,'WINDOW_INTENT_CHANGED')
 return {created:false,data:offerOriginal(r)}
}
export async function priorWindow(tx:Tx,p:WindowActor,order:string,key:string,cmd:Cmd){return old(tx,p,await shipment(tx,p,order,cmd.subOrderId),key,cmd)}
function anchor(raw:string|null,scope:string){
 if(!raw)return null
 try{if(raw.length>1600)throw Error();const v=JSON.parse(Buffer.from(raw,'base64url').toString()),at=new Date(v.at);if(v.scope!==scope||v.v!==1||!id.safeParse(v.id).success||at.toISOString()!==v.at)throw Error();return {at,id:v.id as string}}catch{throw new WindowProblem(400,'INVALID_WINDOW_PAGE')}
}
export async function windowsRead(tx:Tx,p:WindowActor,order:string,q:URLSearchParams,k:string|null){
 if(['subOrderId','cursor','limit','view','offerId'].some(x=>q.getAll(x).length>1))throw new WindowProblem(400,'INVALID_WINDOW_QUERY')
 const sub=q.get('subOrderId')??'',s=await shipment(tx,p,order,sub),mode=q.get('view')??'offers'
 if(k){if(q.has('cursor')||q.has('limit')||q.has('view'))throw new WindowProblem(400,'INVALID_WINDOW_QUERY');const prev=await old(tx,p,s,k);if(!prev)throw new WindowProblem(404,'WINDOW_FILING_NOT_FOUND');return prev.data}
 if(mode==='offer'){
  const offerId=q.get('offerId');if(!id.safeParse(offerId).success||q.has('cursor')||q.has('limit'))throw new WindowProblem(400,'INVALID_WINDOW_QUERY')
  const o=await tx.driverWindowOffers.findFirst({where:{id:offerId!,orderId:order,subOrderId:sub,buyerId:s.order.buyerId,...(p.role==='driver'?{driverId:p.id}:{})},select:offerMeta})
  if(!o)throw new WindowProblem(404,'WINDOW_OFFER_NOT_FOUND')
  return {...offerOriginal(o),revision:o.revision,recordedStatus:o.status,elapsed:o.startsAt.getTime()<=Date.now()}
 }
 if(q.has('offerId')||mode!=='offers'&&mode!=='bookings')throw new WindowProblem(400,'INVALID_WINDOW_QUERY')
 const l=q.get('limit')??'15';if(!/^\d{1,2}$/.test(l)||+l<1||+l>30)throw new WindowProblem(400,'INVALID_WINDOW_PAGE')
 const n=+l,a=await live(tx,s),visible=!!a&&(p.role==='buyer'||a.driverId===p.id),{at:ptr,b}=await pointers(tx,s)
 const scope=JSON.stringify([p.id,order,sub,mode,mode==='offers'?a?.id??null:null]),at=anchor(q.get('cursor'),scope)
 const next=(len:number,last?:{at:Date;id:string})=>len>n&&last?Buffer.from(JSON.stringify({v:1,scope,at:last.at.toISOString(),id:last.id})).toString('base64url'):null
 if(mode==='bookings'){
  const rs=await tx.buyerWindowBookings.findMany({where:{orderId:order,subOrderId:sub,buyerId:s.order.buyerId,...(p.role==='driver'?{driverId:p.id}:{}),...(at?{OR:[{filedAt:{lt:at.at}},{filedAt:at.at,id:{lt:at.id}}]}:{})},select:bookMeta,orderBy:[{filedAt:'desc'},{id:'desc'}],take:n+1})
  const items=rs.slice(0,n),last=items.at(-1);return {orderId:order,subOrderId:sub,items:items.map(booking),nextCursor:next(rs.length,last?{at:last.filedAt,id:last.id}:undefined)}
 }
 const enabled=yes(),now=new Date(),eligible=visible&&enabled
 const cur=b&&visible&&ptr?.assignmentId===a?.id?booking(b):null
 const rs=eligible&&a?await tx.driverWindowOffers.findMany({where:{orderId:order,subOrderId:sub,assignmentId:a.id,buyerId:s.order.buyerId,driverId:a.driverId,status:'open',startsAt:{gt:now},...(at?{OR:[{startsAt:{gt:at.at}},{startsAt:at.at,id:{gt:at.id}}]}:{})},select:offerMeta,orderBy:[{startsAt:'asc'},{id:'asc'}],take:n+1}):[]
 const items=rs.slice(0,n),last=items.at(-1)
 return {orderId:order,subOrderId:sub,viewerRole:p.role,shipmentStatus:s.status,assignmentId:visible?a!.id:null,currentBooking:cur,currentBookingStatus:!cur?null:Date.parse(cur.endsAt)<=now.getTime()?'window_elapsed':Date.parse(cur.startsAt)<=now.getTime()?'window_in_progress':'upcoming',
  capabilities:{canOffer:eligible&&p.role==='driver',canBook:eligible&&p.role==='buyer',reason:!enabled?'operator_not_configured':s.status!=='shipped'?'shipment_not_in_transit':!visible?'no_current_assignment':'eligible'},
  offers:await Promise.all(items.map(async x=>({...offerOriginal(x),revision:x.revision,available:!await busy(tx,a!.driverId,sub,x.startsAt,x.endsAt)}))),
  nextCursor:next(rs.length,last?{at:last.startsAt,id:last.id}:undefined)}
}
export async function writeWindow(tx:Tx,p:WindowActor,order:string,k:string|null,cmd:Cmd){
 const sub=cmd.subOrderId,s=await shipment(tx,p,order,sub)
 if(cmd.action!=='withdraw_offer'){const prev=await old(tx,p,s,k!,cmd);if(prev)return prev}
 else if(p.role!=='driver')throw new WindowProblem(403,'DRIVER_OFFER_ONLY')
 if(!yes())throw new WindowProblem(503,'DRIVER_WINDOWS_NOT_CONFIGURED')
 const a=await live(tx,s)
 if(!a||a.id!==cmd.expectedAssignmentId||p.role==='driver'&&a.driverId!==p.id)throw new WindowProblem(409,'DELIVERY_ASSIGNMENT_CHANGED')
 const audit=(action:string,entityType:string,entityId:string)=>tx.auditLogs.create({data:{actorId:p.id,action,entityType,entityId,metadata:JSON.stringify({orderId:order,subOrderId:sub,assignmentId:a.id})}})
 if(cmd.action==='offer'){
  const start=new Date(cmd.startsAt),end=new Date(cmd.endsAt)
  if(start.getTime()<=Date.now()||end<=start)throw new WindowProblem(422,'ENTER_FUTURE_WINDOW')
  if(await tx.driverWindowOffers.findUnique({where:{assignmentId_startsAt_endsAt:{assignmentId:a.id,startsAt:start,endsAt:end}},select:{id:true}}))throw new WindowProblem(409,'WINDOW_ALREADY_OFFERED')
  const row=await tx.driverWindowOffers.create({data:{orderId:order,subOrderId:sub,buyerId:s.order.buyerId,driverId:p.id,assignmentId:a.id,requestKey:k!,startsAt:start,endsAt:end},select:offerMeta})
  await audit('assigned_driver_offered_window','driverWindowOffers',row.id);return {created:true,data:offerOriginal(row)}
 }
 const o=await tx.driverWindowOffers.findFirst({where:{id:cmd.offerId,assignmentId:a.id,orderId:order,subOrderId:sub,buyerId:s.order.buyerId,driverId:a.driverId},select:offerMeta});if(!o)throw new WindowProblem(404,'WINDOW_OFFER_NOT_FOUND')
 if(cmd.action==='withdraw_offer'){
  if(o.status==='withdrawn'&&o.revision===cmd.offerRevision+1)return {created:false,data:{id:o.id,revision:o.revision,status:'withdrawn'}}
  if(o.status!=='open'||o.revision!==cmd.offerRevision)throw new WindowProblem(409,'WINDOW_OFFER_CHANGED')
  const w=await tx.driverWindowOffers.updateMany({where:{id:o.id,status:'open',revision:cmd.offerRevision},data:{revision:{increment:1},status:'withdrawn'}});if(w.count!==1)throw new WindowProblem(409,'WINDOW_OFFER_CHANGED')
  await audit('assigned_driver_withdrew_unaccepted_window','driverWindowOffers',o.id);return {created:false,data:{id:o.id,revision:o.revision+1,status:'withdrawn'}}
 }
 if(o.status!=='open'||o.revision!==cmd.offerRevision||o.startsAt.getTime()<=Date.now())throw new WindowProblem(409,'WINDOW_OFFER_CHANGED')
 const {at:ptr,b}=await pointers(tx,s),current=ptr&&ptr.assignmentId===a.id&&b?b.id:null
 if(current!==cmd.previousBookingId)throw new WindowProblem(409,'CURRENT_BOOKING_CHANGED')
 if(await busy(tx,a.driverId,sub,o.startsAt,o.endsAt))throw new WindowProblem(409,'WINDOW_NO_LONGER_AVAILABLE')
 const changed=await tx.driverWindowOffers.updateMany({where:{id:o.id,status:'open',revision:cmd.offerRevision,startsAt:{gt:new Date()}},data:{status:'booked',revision:{increment:1}}});if(changed.count!==1)throw new WindowProblem(409,'WINDOW_OFFER_CHANGED')
 const row=await tx.buyerWindowBookings.create({data:{buyerId:p.id,driverId:a.driverId,orderId:order,subOrderId:sub,assignmentId:a.id,requestKey:k!,offerId:o.id,offerRevision:cmd.offerRevision,replacesBookingId:current,startsAt:o.startsAt,endsAt:o.endsAt},select:bookMeta})
 const snap={orderId:order,assignmentId:a.id,driverId:a.driverId,bookingId:row.id,startsAt:o.startsAt,endsAt:o.endsAt}
 await tx.driverWindowSchedule.upsert({where:{subOrderId:sub},create:{...snap,subOrderId:sub},update:snap});await audit('buyer_accepted_assigned_driver_window','buyerWindowBookings',row.id)
 return {created:true,data:booking(row)}
}
