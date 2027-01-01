import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {db} from './db'
import {buyerPaymentRow,buyerPaymentSelect} from './buyer-payment-register'
import type {Prisma} from '@prisma/client'

const select={...buyerPaymentSelect,gatewayResponse:true} satisfies Prisma.paymentsSelect
type Entry=Prisma.paymentsGetPayload<{select:typeof select}>
function record(x:unknown):Record<string,unknown>{return x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{}}
function instant(x:unknown){if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT/.test(x))return null;const ms=Date.parse(x);return Number.isFinite(ms)&&new Date(ms).toISOString()===x?x:null}
function projection(p:Entry){
  let annex:Record<string,unknown>={}
  try{annex=record(JSON.parse(p.gatewayResponse??'null'))}catch{/* Historical non-JSON gateway event markers. */}
  const ref=p.transactionId?.trim(),submittedAt=ref?instant(annex.submittedAt):null,v=record(annex.verification)
  const reviewedAt=ref&&['seller','admin'].includes(String(v.actorType))&&['verify','reject'].includes(String(v.action))?instant(v.at):null
  const state=reviewedAt&&v.action==='reject'&&p.status==='failed'?'manual_report_rejected'
    :reviewedAt&&v.action==='verify'&&p.status==='success'?'manual_report_accepted'
    :p.gatewayResponse==='Verified gateway event'&&p.status==='success'?'gateway_success_recorded'
    :p.gatewayResponse==='Verified gateway event'&&p.status==='failed'?'gateway_failure_recorded'
    :p.status==='pending'&&!ref?'no_reference_recorded'
    :p.status==='pending'&&submittedAt?'manual_report_waiting_review'
    :p.status==='failed'?'failure_source_unconfirmed':'status_only'
  return {...buyerPaymentRow(p),submittedAt,reviewedAt,evidenceState:state,bankDeclineReason:null,chargeInitiated:false,automaticRetryAllowed:false,providerFinalityConfirmed:false}
}
const valid=(s:string)=>s.length>0&&s.length<=190&&!/[\x00-\x1f]/.test(s)
function decode(raw:string|null,view:string,order:string|null){
  if(raw===null)return null
  if(raw.length>1200||!/^[A-Za-z0-9_-]+$/.test(raw))throw Error()
  const [v,o,id]=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
  if(v!==view||o!==order||typeof id!=='string'||!valid(id))throw Error()
  return id
}
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function listAttempts(req:NextRequest,fixed?:'pending'|'failed'){
  const auth=await authenticateRequest(req)
  if(!auth.authenticated||!auth.user)return reply({error:'Authentication required'},401)
  const q=req.nextUrl.searchParams,view=fixed??q.get('view'),order=q.get('orderId'),limitText=q.get('limit')??'24'
  if((view!=='pending'&&view!=='failed')||(order!==null&&!valid(order))||!/^([1-9]\d?|100)$/.test(limitText))return reply({error:'Invalid attempt filters'},400)
  let before:string|null
  try{before=decode(q.get('cursor'),view,order)}catch{return reply({error:'Invalid attempt cursor'},400)}
  const limit=Number(limitText),where={order:{buyerId:auth.user.id},status:view,...(order?{orderId:order}:{})}
  try{
    // Historical payment records do not have a creation timestamp. Stable ID order is NOT newest first.
    const [total,rows]=await db.$transaction([db.payments.count({where}),db.payments.findMany({where:{...where,...(before?{id:{lt:before}}:{})},select,orderBy:{id:'desc'},take:limit+1})])
    const data=rows.slice(0,limit).map(projection),hasMore=rows.length>limit
    return reply({success:true,data,meta:{total,hasMore,nextCursor:hasMore?Buffer.from(JSON.stringify([view,order,data.at(-1)!.id])).toString('base64url'):null}})
  }catch{return reply({error:'Could not read payment attempts'},500)}
}
export async function attemptDetail(req:NextRequest,id:string){
  const auth=await authenticateRequest(req)
  if(!auth.authenticated||!auth.user)return reply({error:'Authentication required'},401)
  const order=req.nextUrl.searchParams.get('orderId')
  if(!valid(id)||(order!==null&&!valid(order)))return reply({error:'Invalid attempt scope'},400)
  try{
    const p=await db.payments.findFirst({where:{id,order:{buyerId:auth.user.id},...(order?{orderId:order}:{})},select})
    return p?reply({success:true,data:projection(p)}):reply({error:'Payment attempt not found'},404)
  }catch{return reply({error:'Could not read payment attempt'},500)}
}
