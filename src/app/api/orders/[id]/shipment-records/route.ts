import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
type C={params:Promise<{id:string}>}
const reply=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
const problem=(code:string,status:number)=>reply({error:code,code},status)
const border={source:'no_connected_international_authority',internationalConsignment:null,carrierVerifiedEvents:null,customsDecision:null,assessedDuties:null,officialDocuments:null,acceptsCustomsUploads:false,canBookCarrier:false} as const
const statuses=new Set(['pending','confirmed','packed','shipped','picked_up','in_transit','out_for_delivery','delivered','cancelled','returned','failed_delivery'])
const state=(s:string)=>statuses.has(s)?s:'other_recorded'
const leg={id:true,status:true,trackingNumber:true,shippingMethodName:true,supplierId:true} as const
type Leg={id:string;status:string;trackingNumber:string|null;shippingMethodName:string|null;supplierId:string}
const show=(s:Leg,name:string|null)=>({id:s.id,status:state(s.status),supplier:{id:s.supplierId,companyName:name},reference:s.trackingNumber?.trim()||null,orderedMethod:s.shippingMethodName?.trim()||null,source:'marketplace_shipment_record' as const,carrierVerified:false})
function cursor(raw:string|null,scope:string){if(!raw)return null;try{if(raw.length>2200)throw Error();const v=JSON.parse(Buffer.from(raw,'base64url').toString()),at=new Date(v.at);if(v.scope!==scope||v.v!==1||typeof v.id!=='string'||!v.id||v.id.length>160||at.toISOString()!==v.at)throw Error();return {at,id:v.id as string}}catch{throw Error('INVALID_PAGE')}}
const next=(scope:string,at:Date,id:string)=>Buffer.from(JSON.stringify({v:1,scope,at:at.toISOString(),id})).toString('base64url')
/** Ordinary marketplace records only. Never fetch/send documents, locations, commercial terms from other suppliers, or carrier events. */
export async function GET(r:NextRequest,{params}:C){try{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return problem('SIGN_IN_REQUIRED',401)
 const actor=a.user,rl=checkRateLimit(r,'scoped-marketplace-leg',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const {id}=await params,q=r.nextUrl.searchParams;if(['subOrderId','cursor','limit'].some(k=>q.getAll(k).length>1))return problem('INVALID_PAGE',400)
 const sub=q.get('subOrderId'),ls=q.get('limit')??'20';if(!/^\d{1,2}$/.test(ls)||+ls<1||+ls>50||sub!==null&&(!sub.trim()||sub.length>160))return problem('INVALID_PAGE',400)
 const n=+ls
 const res=await db.$transaction(async tx=>{
  const ord=await tx.orders.findUnique({where:{id},select:{id:true,orderNumber:true,buyerId:true}});if(!ord)return {status:404 as const}
  let supplier:string|null=null;if(actor.id!==ord.buyerId&&actor.userType!=='admin'){if(actor.userType!=='supplier')return {status:404 as const}
   const own=await tx.supplierProfiles.findUnique({where:{userId:actor.id},select:{id:true}});if(!own||!await tx.subOrders.findFirst({where:{orderId:id,supplierId:own.id},select:{id:true}}))return {status:404 as const};supplier=own.id}
  const scope=JSON.stringify([actor.id,actor.userType,ord.id,supplier,sub]),at=cursor(q.get('cursor'),scope),where={orderId:id,...supplier&&{supplierId:supplier}},common={orderId:id,orderNumber:ord.orderNumber,internationalEvidence:border}
  if(!sub){const rows=await tx.subOrders.findMany({where:{...where,...at&&{OR:[{createdAt:{lt:at.at}},{createdAt:at.at,id:{lt:at.id}}]}},orderBy:[{createdAt:'desc'},{id:'desc'}],take:n+1,select:{...leg,createdAt:true}}),page=rows.slice(0,n),last=page.at(-1)
   const dirs=await tx.supplierProfiles.findMany({where:{id:{in:[...new Set(page.map(s=>s.supplierId))]}},select:{id:true,companyName:true}}),names=new Map(dirs.map(d=>[d.id,d.companyName]));return {status:200 as const,data:{...common,kind:'shipment_list',items:page.map(s=>show(s,names.get(s.supplierId)??null)),nextCursor:rows.length>n&&last?next(scope,last.createdAt,last.id):null}}}
  const selected=await tx.subOrders.findFirst({where:{...where,id:sub},select:leg});if(!selected)return {status:404 as const}
  const rows=await tx.orderTracking.findMany({where:{subOrderId:sub,status:{not:'gps_ping'},...at&&{OR:[{trackedAt:{lt:at.at}},{trackedAt:at.at,id:{lt:at.id}}]}},orderBy:[{trackedAt:'desc'},{id:'desc'}],take:n+1,select:{id:true,trackedAt:true,status:true}}),page=rows.slice(0,n),last=page.at(-1)
  const supplierRow=await tx.supplierProfiles.findUnique({where:{id:selected.supplierId},select:{companyName:true}});return {status:200 as const,data:{...common,kind:'selected_marketplace_shipment',shipment:show(selected,supplierRow?.companyName??null),events:page.map(t=>({id:t.id,status:state(t.status),recordedAt:t.trackedAt.toISOString(),source:'marketplace_tracking_entry',carrierVerified:false})),nextCursor:rows.length>n&&last?next(scope,last.trackedAt,last.id):null}}
 })
 if(res.status!==200)return problem('SHIPMENT_OR_ORDER_NOT_FOUND',404);return reply({success:true,data:res.data})
}catch(e){return e instanceof Error&&e.message==='INVALID_PAGE'?problem('INVALID_PAGE',400):problem('SHIPMENT_RECORD_UNAVAILABLE',503)}}
