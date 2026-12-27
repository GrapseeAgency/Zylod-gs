import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit } from '@/lib/rate-limit'
import {acquireCheckoutKey,checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {terminalDeliveryStatuses} from '@/lib/delivery-position'

/**
 * Admin management of delivery assignments (ADMIN ONLY).
 *
 * POST   /api/admin/deliveries/assignments  — assign a driver to a sub-order
 * GET    /api/admin/deliveries/assignments?orderId=…&subOrderId=…
 *
 * Assignments are what make live tracking possible: the driver's phone can
 * only POST pings for sub-orders it holds an ACTIVE assignment for, and the
 * customer's live map only renders while such an assignment exists. There
 * is deliberately no self-assignment path for drivers.
 */

const AssignSchema = z.object({
  subOrderId: z.string().min(1),
  driverId: z.string().min(1),
})

export async function POST(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Admin authentication required' },
      { status: 401 }
    )
  }

  const rl = checkRateLimit(request, 'admin-assign', 60, 60_000)
  if (!rl.ok) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const parsed = AssignSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid payload', issues: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }
  const { subOrderId, driverId } = parsed.data

  let release=()=>{}
  try {
    // One write for the same shipment at a time. Database transaction also
    // rechecks current shipment and driver state before any session change.
    release=await acquireCheckoutKey('delivery-assignment',subOrderId)
    const result=await checkoutTransaction(true,async tx=>{
      const driver=await tx.users.findUnique({where:{id:driverId},select:{id:true,userType:true,accountStatus:true}})
      if(!driver)return {error:'Driver user not found',status:404} as const
      if(driver.userType!=='driver')return {error:'Choose an actual driver account.',status:400} as const
      if(driver.accountStatus!=='active')return {error:'This driver account is not active.',status:400} as const
      const subOrder=await tx.subOrders.findUnique({where:{id:subOrderId},select:{status:true}})
      if(!subOrder)return {error:'Sub-order not found',status:404} as const
      if(terminalDeliveryStatuses.includes(subOrder.status))return {error:'This shipment is closed; no driver assignment can be recorded.',status:400} as const
      const active=await tx.deliveryAssignments.findMany({where:{subOrderId,status:'active'},include:{driver:{select:{id:true,email:true,phone:true}}}})
      if(active.length>1)return {error:'Multiple active assignment records require operator review.',status:409} as const
      if(active[0]?.driverId===driverId)return {assignment:active[0],replayed:true} as const
      const now=new Date()
      if(active.length)await tx.deliveryAssignments.updateMany({where:{subOrderId,status:'active'},data:{status:'cancelled',completedAt:now}})
      const assignment=await tx.deliveryAssignments.create({data:{subOrderId,driverId,status:'active'},include:{driver:{select:{id:true,email:true,phone:true}}}})
      await tx.auditLogs.create({data:{actorId:auth.user!.id,action:'delivery.assignment.create',entityType:'deliveryAssignments',entityId:assignment.id,metadata:JSON.stringify({subOrderId,driverId,previousAssignmentId:active[0]?.id??null})}})
      return {assignment,replayed:false} as const
    })
    if('error' in result)return NextResponse.json({error:result.error},{status:result.status})
    const assignment=result.assignment
    return NextResponse.json({ok:true,replayed:result.replayed,assignment:{id:assignment.id,subOrderId:assignment.subOrderId,status:assignment.status,assignedAt:assignment.assignedAt.toISOString(),driver:{id:assignment.driver.id,name:assignment.driver.email?.split('@')[0]||assignment.driver.phone||assignment.driver.id}}})
  }catch(err){
    if(isCheckoutBusy(err))return NextResponse.json({error:'Assignment service temporarily busy; reload the recorded assignment and retry.'},{status:503})
    console.error('Assignment POST error:',err)
    return NextResponse.json({error:'Failed to create assignment'},{status:500})
  }finally{release()}
}

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Admin authentication required' },
      { status: 401 }
    )
  }

  const { searchParams } = new URL(request.url)
  const orderId = searchParams.get('orderId')
  const subOrderId = searchParams.get('subOrderId')

  try {
    let subOrderIds: string[] | undefined
    if (subOrderId) {
      subOrderIds = [subOrderId]
    } else if (orderId) {
      const sos = await db.subOrders.findMany({
        where: { orderId },
        select: { id: true },
      })
      subOrderIds = sos.map((s) => s.id)
    }

    const where=subOrderIds?{subOrderId:{in:subOrderIds}}:{}
    const [assignments,totalCount,activeCount]=await Promise.all([db.deliveryAssignments.findMany({
      where,
      include: {
        driver: { select: { id: true, email: true, phone: true } },
        subOrder: { select: { id: true, status: true, orderId: true } },
      },
      orderBy:[{assignedAt:'desc'},{id:'desc'}],
      take:100,
    }),db.deliveryAssignments.count({where}),db.deliveryAssignments.count({where:{...where,status:'active',subOrder:{status:{notIn:terminalDeliveryStatuses}}}})])

    return NextResponse.json({
      totalCount,activeCount,
      assignments: assignments.map((a) => ({
        id: a.id,
        subOrderId: a.subOrderId,
        orderId: a.subOrder.orderId,
        subOrderStatus: a.subOrder.status,
        status:a.status,
        trackingActive:a.status==='active'&&!terminalDeliveryStatuses.includes(a.subOrder.status),
        assignedAt: a.assignedAt.toISOString(),
        completedAt: a.completedAt?.toISOString() || null,
        driver: {
          id: a.driver.id,
          name: a.driver.email?.split('@')[0] || a.driver.phone || a.driver.id,
        },
      })),
    })
  } catch (err) {
    console.error('Assignment GET error:', err)
    return NextResponse.json(
      { error: 'Failed to list assignments' },
      { status: 500 }
    )
  }
}
