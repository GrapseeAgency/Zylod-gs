import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import {statementFilter,statementWindow} from '@/lib/supplier-statement-window'

export async function GET(request: NextRequest) {
 const auth=await requireUserType(request,['supplier'])
 if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Supplier authentication required'},{status:auth.user?403:401})
 let filter:ReturnType<typeof statementFilter>
 try{filter=statementFilter(request.nextUrl.searchParams,auth.user.id)}catch{return NextResponse.json({error:'Invalid selection, Dhaka date or continuation.'},{status:400})}
 try{
  const profile=await db.supplierProfiles.findUnique({where:{userId:auth.user.id},select:{id:true}})
  if(!profile)return NextResponse.json({error:'Supplier profile required'},{status:403})
  const where={supplierId:profile.id,status:{not:'cancelled'}}
  const result=await db.$transaction(async tx=>{
   const window=await statementWindow(tx,auth.user!.id,profile.id,filter),ids=window.ids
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
   return {totalGross:window.gross,pageGross:items.reduce((n,r)=>n+r.grossAmount,0),totalCommissions:null,commissionStatus:'not_recorded',totalOrderCount:window.totalOrders,totalShipmentCount:window.totalShipments,items,
    hasMore:window.hasMore,nextCursor:window.next,selectedEvidence:filter.e,period:{mode:filter.p.mode,from:filter.p.from,to:filter.p.to,timeZone:'Asia/Dhaka',dateField:'latest_owned_non_cancelled_shipment'},commissionLifecycleAvailable:false,
    metricNotes:['Booked non-cancelled shipment goods and quoted freight, including unpaid and returned shipments. This is not a cash receipt or net earnings.','No separately approved commission/fee ledger is recorded; no rate, earned commission or waiver is implied. Wallet releases and held escrow are recorded evidence, not proof of external bank settlement.']}
  })
  return NextResponse.json({success:true,data:result},{headers:{'Cache-Control':'private, no-store'}})
 }catch(error){console.error('Commission statement error',error);return NextResponse.json({error:'Unable to load commission statements'},{status:500})}
}
