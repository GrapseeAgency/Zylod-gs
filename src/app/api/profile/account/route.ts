import {z} from 'zod'
import {randomUUID} from 'node:crypto'
import { clearAuthCookie } from '@/lib/auth'
import { invalidateKycCaches } from '@/lib/kyc-private'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

/**
 * GET /api/profile/account — Real account metadata and stats for the logged-in user.
 * DELETE /api/profile/account — Real account deletion request (marks account suspended/deleted).
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    // 🐞 Task 73: products.supplierId stores supplierProfiles.id — the OLD
    // code counted by users.id, so the seller's product count was ALWAYS 0.
    const profile = await db.supplierProfiles.findUnique({
      where: { userId },
      select: { id: true },
    })

    const [ordersCount, productsCount, reviewsCount, user] = await Promise.all([
      db.orders.count({ where: { buyerId: userId } }),
      db.products.count({ where: { supplierId: profile?.id ?? 'none' } }),
      db.reviews.count({ where: { buyerId: userId } }),
      db.users.findUnique({
        where: { id: userId },
        select: { createdAt: true, accountStatus: true, userType: true, email: true, phone: true },
      }),
    ])

    return NextResponse.json({
      success: true,
      data: {
        userId,
        accountStatus: user?.accountStatus??null,
        userType: user?.userType,
        email: user?.email,
        phone: user?.phone,
        createdAt: user?.createdAt,
        ordersCount,
        productsCount,
        reviewsCount,
      },
    })
  } catch (error) {
    console.error('Account GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-account-delete', 5, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const parsed=z.object({confirmation:z.literal('DELETE'),reason:z.string().trim().max(500).optional()}).strict().safeParse(await request.json().catch(()=>null))
    if(!parsed.success)return NextResponse.json({error:'Confirmation text must be DELETE, with an optional short reason'},{status:400})
    const actor=auth.user
    if(!['buyer','supplier'].includes(actor.userType))return NextResponse.json({error:'This account role requires an authorized support/administrator deactivation procedure'},{status:403})
    const result=await db.$transaction(async tx=>{
      const current=await tx.users.findUnique({where:{id:actor.id},select:{id:true,userType:true,accountStatus:true}})
      if(!current||current.accountStatus!=='active')return {status:409,error:'Account is no longer active'}
      const supplier=actor.userType==='supplier'?await tx.supplierProfiles.findUnique({where:{userId:actor.id},select:{id:true}}):null
      if(actor.userType==='supplier'&&!supplier)return {status:409,error:'Supplier identity requires support review'}
      if(supplier&&await tx.products.findFirst({where:{supplierId:supplier.id,isActive:true},select:{id:true}}))return {status:409,error:'Unlist active products before deactivating your seller account'}
      const shipments=await tx.subOrders.findMany({where:{
        ...(supplier?{supplierId:supplier.id}:{order:{buyerId:actor.id}}),
        status:{not:'cancelled'},
      },select:{id:true,status:true,orderId:true,order:{select:{paymentStatus:true}}}})
      if(shipments.some(s=>!['delivered','returned'].includes(s.status)||!['paid','refunded'].includes(s.order.paymentStatus)))return {status:409,error:'Complete or reconcile open order obligations before deactivating'}
      const orderIds=[...new Set(shipments.map(s=>s.orderId))]
      if(!supplier&&shipments.length){
        const acknowledged=await tx.auditLogs.findMany({where:{action:'buyer_receipt_confirmed',entityType:'subOrders',actorId:actor.id,entityId:{in:shipments.filter(s=>s.order.paymentStatus==='paid').map(s=>s.id)}},select:{entityId:true}})
        const confirmed=new Set(acknowledged.map(a=>a.entityId))
        if(shipments.some(s=>s.order.paymentStatus==='paid'&&!confirmed.has(s.id)))return {status:409,error:'Confirm or reconcile delivered/returned purchases before deactivating'}
      }
      const [wallet,pendingPayout,held,returnClaim,dispute,paymentClaim,sample]=await Promise.all([
        tx.wallets.findUnique({where:{userId:actor.id},select:{balance:true}}),
        supplier?tx.sellerPayouts.findFirst({where:{supplierId:supplier.id,status:{in:['pending','processing']}},select:{id:true}}):tx.buyerPayouts.findFirst({where:{userId:actor.id,status:{in:['pending','processing']}},select:{id:true}}),
        tx.escrowAccounts.findFirst({where:{...(supplier?{supplierId:supplier.id}:{buyerId:actor.id}),status:{in:['held','partial_release']}},select:{id:true}}),
        tx.returnRequests.findFirst({where:{...(supplier?{orderId:{in:orderIds}}:{buyerId:actor.id}),status:{in:['pending','approved']}},select:{id:true}}),
        tx.complaints.findFirst({where:{...(supplier?{orderId:{in:orderIds}}:{buyerId:actor.id}),status:{in:['open','in_review']}},select:{id:true}}),
        tx.payments.findFirst({where:{orderId:{in:orderIds},status:'pending',transactionId:{not:null}},select:{id:true}}),
        tx.sampleOrders.findFirst({where:{...(supplier?{supplierId:supplier.id}:{buyerId:actor.id}),status:{in:['requested','shipped']}},select:{id:true}}),
      ])
      if((wallet&&Math.round(wallet.balance*100)!==0)||pendingPayout||held||returnClaim||dispute||paymentClaim||sample)return {status:409,error:'Resolve outstanding funds, claims, complaints, returns or samples before account deactivation'}
      // Successful historical payments of legacy orders can still be
      // outstanding even if the cancelled shipment was omitted above.
      if(!supplier&&await tx.payments.findFirst({where:{order:{buyerId:actor.id},status:'pending',transactionId:{not:null}},select:{id:true}}))return {status:409,error:'An external payment claim requires reconciliation before deactivation'}
      const updated=await tx.users.updateMany({where:{id:actor.id,accountStatus:'active'},data:{accountStatus:'suspended',suspendedAt:new Date(),suspensionReason:'Account deactivated at the account holder’s request. Records retained pending authorized retention review.',suspensionRef:'ACCOUNT-'+randomUUID()}})
      if(updated.count!==1)return {status:409,error:'Account changed; reload and try again'}
      await tx.sessions.deleteMany({where:{userId:actor.id}})
      await tx.otpCodes.updateMany({where:{userId:actor.id,isUsed:false},data:{isUsed:true}})
      await tx.pushTokens.deleteMany({where:{userId:actor.id}})
      await tx.auditLogs.create({data:{actorId:actor.id,action:'account_self_deactivated',entityType:'users',entityId:actor.id,metadata:JSON.stringify({reason:parsed.data.reason??null,status:'suspended',permanentDeletion:false})}})
      return {status:200}
    })
    if(result.status!==200)return NextResponse.json({error:result.error},{status:result.status})
    invalidateKycCaches()
    const response=NextResponse.json({success:true,message:'Account deactivated and sessions revoked. Records are retained; permanent erasure requires an authorized retention review.',data:{accountStatus:'suspended',permanentDeletion:false}})
    clearAuthCookie(response)
    return response
  } catch (error) {
    console.error('Account DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}