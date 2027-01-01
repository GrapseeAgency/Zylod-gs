import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from './auth'
import {db} from './db'
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const key=(s:string)=>s.length>0&&s.length<=190&&!/[\x00-\x1f]/.test(s)
type RecordRow={id:string;orderId:string;orderNumber:string;returnRequestId:string;returnNumber:string;amount:number;method:string;reference:string;status:string;createdAt:Date;externalId:string|null;settledAt:Date|null;recordedAt:Date|null}
function wire(r:RecordRow){
 return {id:r.id,orderId:r.orderId,orderNumber:r.orderNumber,returnRequestId:r.returnRequestId,returnNumber:r.returnNumber,amount:r.amount,currency:'BDT',method:r.method,reference:r.reference,status:r.status,createdAt:r.createdAt.toISOString(),
  externalTransferEvidence:r.externalId&&r.settledAt&&r.recordedAt?{source:'operator_attestation',amount:r.amount,currency:'BDT',method:r.method,reference:r.reference,settledAt:r.settledAt.toISOString(),recordedAt:r.recordedAt.toISOString()}:null,
  // These filings are external. The wallet statement has independent entries;
  // amount, untyped relatedEntityId or matching timestamps do not establish a link.
  walletCreditEvidence:null,bankArrivalConfirmed:false}
}
export async function readRefunds(req:NextRequest,selected?:string){
 const auth=await authenticateRequest(req)
 if(!auth.authenticated||!auth.user)return reply({error:'Authentication required'},401)
 const q=req.nextUrl.searchParams,order=q.get('orderId'),ret=q.get('returnRequestId'),raw=q.get('limit')??'24',cur=q.get('cursor')
 if([order,ret,selected].some(s=>s!=null&&!key(s))||!/^([1-9]\d?|100)$/.test(raw)||(selected&&cur!==null))return reply({error:'Invalid refund scope'},400)
 let past=Prisma.empty
 if(cur!==null){
  try{
   if(!/^[A-Za-z0-9_-]{1,1500}$/.test(cur))throw Error()
   const [o,r,when,id]=JSON.parse(Buffer.from(cur,'base64url').toString('utf8')),at=new Date(when)
   if(o!==order||r!==ret||at.toISOString()!==when||typeof id!=='string'||!key(id))throw Error()
   past=Prisma.sql`AND (f.createdAt < ${at} OR (f.createdAt = ${at} AND f.id < ${id}))`
  }catch{return reply({error:'Invalid refund cursor'},400)}
 }
 const joins=Prisma.sql`FROM refunds f JOIN orders o ON o.id=f.orderId AND o.buyerId=f.buyerId JOIN returnRequests r ON r.id=f.returnRequestId AND r.orderId=f.orderId AND r.buyerId=f.buyerId`
 const scope=Prisma.sql`WHERE f.buyerId=${auth.user.id} ${order?Prisma.sql`AND f.orderId=${order}`:Prisma.empty} ${ret?Prisma.sql`AND f.returnRequestId=${ret}`:Prisma.empty} ${selected?Prisma.sql`AND f.id=${selected}`:Prisma.empty}`
 const limit=selected?1:Number(raw)
 try{
  const [counts,rows]=await db.$transaction([db.$queryRaw<{n:bigint}[]>`SELECT COUNT(*) AS n ${joins} ${scope}`,db.$queryRaw<RecordRow[]>`
  SELECT f.id,f.orderId,o.orderNumber,f.returnRequestId,r.returnNumber,f.amount,f.method,f.reference,f.status,f.createdAt,e.id AS externalId,e.settledAt AS settledAt,e.createdAt AS recordedAt
  ${joins} LEFT JOIN outboundTransferRecords e ON e.rail='return_refund' AND e.ledgerEntryId=f.id AND e.beneficiaryUserId=f.buyerId AND f.status='processed' AND e.method=f.method AND e.amount=f.amount AND e.reference=f.reference AND e.referenceKey=UPPER(TRIM(f.reference)) AND TRIM(e.statementLocator)!='' AND TRIM(e.attestedById)!=''
  ${scope} ${past} ORDER BY f.createdAt DESC, f.id DESC LIMIT ${limit+1}`])
  const data=rows.slice(0,limit).map(wire)
  if(selected)return data[0]?reply({success:true,data:data[0]}):reply({error:'Refund record not found'},404)
  const hasMore=rows.length>limit,last=data.at(-1)
  return reply({success:true,data,meta:{total:Number(counts[0]?.n??0),hasMore,nextCursor:hasMore&&last?Buffer.from(JSON.stringify([order,ret,last.createdAt,last.id])).toString('base64url'):null}})
 }catch{return reply({error:'Could not read refund records'},500)}
}
