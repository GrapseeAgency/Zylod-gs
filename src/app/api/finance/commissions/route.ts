import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request,['supplier'])
  if (!auth.authenticated || !auth.user) return NextResponse.json({error:'Supplier authentication required'},{status:401})
  try {
    const profile=await db.supplierProfiles.findUnique({where:{userId:auth.user.id},select:{id:true}})
    if(!profile) return NextResponse.json({error:'Supplier profile required'},{status:403})
    const rows=await db.subOrders.findMany({where:{supplierId:profile.id,status:{not:'cancelled'}},include:{order:{select:{id:true,orderNumber:true,paymentStatus:true}}},orderBy:{createdAt:'desc'},take:100})
    const ids=[...new Set(rows.map(s=>s.orderId))]
    const escrow=await db.escrowAccounts.findMany({where:{supplierId:profile.id,orderId:{in:ids}}})
    const items=ids.map(id=>{
      const ss=rows.filter(r=>r.orderId===id)
      const released=escrow.filter(r=>r.orderId===id&&r.status==='released').reduce((sum,r)=>sum+r.amount,0)
      const held=escrow.filter(r=>r.orderId===id&&r.status==='held').reduce((sum,r)=>sum+r.amount,0)
      return {id,orderNumber:ss[0].order.orderNumber,subOrderNumber:ss.length===1?ss[0].id.slice(-6).toUpperCase():'Multiple shipments',date:ss[0].createdAt.toISOString(),
        grossAmount:ss.reduce((sum,r)=>sum+r.subtotal+(r.shippingCost??0),0),
        ratePercent:'Not recorded',commissionAmount:0,commissionStatus:'not_recorded',netPayout:released,heldAmount:held,
        status:held>0?'in_escrow':released>0?'released_to_wallet':ss[0].order.paymentStatus==='paid'?'awaiting_reconciliation':'awaiting_payment'}
    })
    return NextResponse.json({success:true,data:{totalGross:items.reduce((s,r)=>s+r.grossAmount,0),totalCommissions:0,commissionStatus:'not_recorded',items}})
  }catch(error){console.error('Commission statement error',error);return NextResponse.json({error:'Unable to load commission statements'},{status:500})}
}
