import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import {Prisma} from '@prisma/client'

type Cursor={at:string;id:string}
function pagination(params:URLSearchParams){
 const raw=params.get('limit')??'100'
 if(!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>100)throw Error('Statement page size must be 1 to 100.')
 const token=params.get('cursor')
 let cursor:Cursor|null=null
 if(token!==null){
  if(!/^[A-Za-z0-9_-]{1,512}$/.test(token))throw Error('Invalid statement continuation.')
  try{
   const x=JSON.parse(Buffer.from(token,'base64url').toString()) as Cursor
   if(typeof x.id!=='string'||!x.id||x.id.length>128||typeof x.at!=='string'||new Date(x.at).toISOString()!==x.at)throw Error()
   cursor=x
  }catch{throw Error('Invalid statement continuation.')}
 }
 return {limit:Number(raw),cursor}
}

export async function GET(request: NextRequest) {
 const auth=await requireUserType(request,['supplier'])
 if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Supplier authentication required'},{status:auth.user?403:401})
 let paging:ReturnType<typeof pagination>
 try{paging=pagination(new URL(request.url).searchParams)}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Invalid statement page'},{status:400})}
 try{
  const profile=await db.supplierProfiles.findUnique({where:{userId:auth.user.id},select:{id:true}})
  if(!profile)return NextResponse.json({error:'Supplier profile required'},{status:403})
  const exact=request.nextUrl.searchParams.get('orderId')
  if(exact!==null&&(!exact||exact.length>190||paging.cursor))return NextResponse.json({error:'Invalid order scope'},{status:400})
  const number=request.nextUrl.searchParams.get('orderNumber')
  if(number!==null&&(!number.trim()||number.length>190||paging.cursor||exact))return NextResponse.json({error:'Invalid order number'},{status:400})
  const where={supplierId:profile.id,status:{not:'cancelled'},...(exact?{orderId:exact}:{}),...(number?{order:{orderNumber:number}}:{})}
  const {limit,cursor}=paging
  const having:Prisma.subOrdersScalarWhereWithAggregatesInput|undefined=cursor?{OR:[{createdAt:{_max:{lt:new Date(cursor.at)}}},{AND:[{createdAt:{_max:{equals:new Date(cursor.at)}}},{orderId:{lt:cursor.id}}]}]}:undefined
  const result=await db.$transaction(async tx=>{
   // Pick complete parent groups by newest own eligible shipment, with a
   // stable date+order-key continuation. Never truncate a sibling because
   // it falls outside the row window.
   const [parents,totals,parentCount]=await Promise.all([
    tx.subOrders.groupBy({by:['orderId'],where,having,_max:{createdAt:true},orderBy:[{_max:{createdAt:'desc'}},{orderId:'desc'}],take:limit+1}),
    tx.subOrders.aggregate({where,_sum:{subtotal:true,shippingCost:true},_count:{id:true}}),
    tx.$queryRaw<Array<{count:bigint}>>`SELECT COUNT(DISTINCT "orderId") AS "count" FROM "subOrders" WHERE "supplierId"=${profile.id} AND "status"<>'cancelled' ${exact?Prisma.sql`AND orderId=${exact}`:Prisma.empty} ${number?Prisma.sql`AND orderId IN (SELECT id FROM orders WHERE orderNumber=${number})`:Prisma.empty}`,
   ])
   const visible=parents.slice(0,limit),ids=visible.map(p=>p.orderId)
   const [rows,escrow,postings]=await Promise.all([
    tx.subOrders.findMany({where:{...where,orderId:{in:ids}},include:{order:{select:{id:true,orderNumber:true,paymentStatus:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}]}),
    tx.escrowAccounts.findMany({where:{supplierId:profile.id,orderId:{in:ids}}}),
    tx.walletTransactions.findMany({where:{wallet:{userId:auth.user!.id},type:'payout',relatedEntityId:{in:ids}},select:{id:true,relatedEntityId:true,postingCurrency:true,amount:true}}),
   ])
   const rowsByOrder=new Map<string,typeof rows>(),escrowByOrder=new Map<string,typeof escrow>()
   for(const row of rows){const group=rowsByOrder.get(row.orderId)??[];group.push(row);rowsByOrder.set(row.orderId,group)}
   for(const row of escrow){const group=escrowByOrder.get(row.orderId)??[];group.push(row);escrowByOrder.set(row.orderId,group)}
   const items=ids.map(id=>{
    const ss=rowsByOrder.get(id)!,ee=escrowByOrder.get(id)??[]
    const book=(entries:{valid:boolean;amount:number}[])=>{
     let minor=0,unknown=0
     for(const e of entries){const n=Math.round(e.amount*100)
      if(!e.valid||n<0||!Number.isSafeInteger(n)||Math.abs(e.amount-n/100)>1e-8||!Number.isSafeInteger(minor+n)){unknown++;continue}
      minor+=n
     }
     return {knownAmount:minor/100,unknownCount:unknown,recordCount:entries.length,total:unknown?null:minor/100}
    }
    const heldBook=book(ee.filter(r=>r.status==='held').map(r=>({amount:r.amount,valid:r.fundingCurrency==='BDT'})))
    const releasedBook=book(ee.filter(r=>r.status==='released').map(r=>({amount:r.amount,valid:r.fundingCurrency==='BDT'})))
    const orderPosts=postings.filter(r=>r.relatedEntityId===id)
    const posted=book(orderPosts.map(r=>({amount:r.amount,valid:r.postingCurrency==='BDT'&&r.amount>0})))
    const held=heldBook.total,released=posted.total===null||releasedBook.total===null||posted.total!==releasedBook.total?null:posted.total
    const paymentStatus=ss[0].order.paymentStatus
    const status=held!==null&&held>0?'in_escrow':released===null||held===null?'evidence_incomplete':released>0?'released_to_wallet':paymentStatus==='refunded'?'refund_status_recorded':ss.every(r=>r.status==='returned')?'returned_shipments':paymentStatus==='paid'?'awaiting_reconciliation':'awaiting_payment'
    return {id,orderNumber:ss[0].order.orderNumber,subOrderNumber:ss.length===1?ss[0].id.slice(-6).toUpperCase():'Multiple shipments',date:ss[0].createdAt.toISOString(),shipmentCount:ss.length,
     grossAmount:ss.reduce((n,r)=>n+r.subtotal+(r.shippingCost??0),0),paymentStatus,fulfillmentStatuses:[...new Set(ss.map(r=>r.status))],
     ratePercent:'Not recorded',commissionAmount:null,commissionStatus:'not_recorded',netPayout:released,heldAmount:held,heldEscrow:heldBook,releasedEscrow:releasedBook,postedProceeds:posted,walletEntryId:released!==null&&released>0&&orderPosts.length===1?orderPosts[0].id:null,bankArrivalConfirmed:false,status}
   })
   const last=visible.at(-1),hasMore=parents.length>limit
   return {totalGross:(totals._sum.subtotal??0)+(totals._sum.shippingCost??0),pageGross:items.reduce((n,r)=>n+r.grossAmount,0),totalCommissions:null,commissionStatus:'not_recorded',totalOrderCount:Number(parentCount[0]?.count??0),totalShipmentCount:totals._count.id,items,
    hasMore,nextCursor:hasMore&&last?Buffer.from(JSON.stringify({at:last._max.createdAt!.toISOString(),id:last.orderId})).toString('base64url'):null,
    metricNotes:['Booked non-cancelled shipment goods and quoted freight, including unpaid and returned shipments. This is not a cash receipt or net earnings.','No separately approved commission/fee ledger is recorded; no rate, earned commission or waiver is implied. Wallet releases and held escrow are recorded evidence, not proof of external bank settlement.']}
  })
  return NextResponse.json({success:true,data:result})
 }catch(error){console.error('Commission statement error',error);return NextResponse.json({error:'Unable to load commission statements'},{status:500})}
}
