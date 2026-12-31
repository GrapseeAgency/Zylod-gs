import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { notifyOrderMilestone, notifyDeliveryDispatch } from '@/lib/notifications'

/**
 * GET /api/orders/[id]/track — real tracking timeline + latest live GPS position for a sub-order.
 * Query params: subOrderId (optional — if omitted uses the first sub-order)
 *
 * POST /api/orders/[id]/track — driver pushes live GPS coordinates.
 * Body: { subOrderId, lat, lng, accuracy?, speed?, status?, note?, driverSessionId? }
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const searchParams = request.nextUrl.searchParams
    const subOrderId = searchParams.get('subOrderId')

    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    // Read in one snapshot, authorizing the current account before fetching any
    // timeline. A supplier participating in a shared order sees only its own
    // shipments; ordinary buyer/admin views retain their original shape.
    const actor=auth.user
    const result=await db.$transaction(async tx=>{
      const order=await tx.orders.findUnique({where:{id},select:{id:true,orderNumber:true,buyerId:true}})
      if(!order)return {status:404 as const}
      let supplierScope:string|null=null
      if(order.buyerId!==actor.id&&actor.userType!=='admin'){
        if(actor.userType!=='supplier')return {status:403 as const}
        const p=await tx.supplierProfiles.findUnique({where:{userId:actor.id},select:{id:true}})
        if(!p||!await tx.subOrders.findFirst({where:{orderId:order.id,supplierId:p.id},select:{id:true}}))return {status:403 as const}
        supplierScope=p.id
      }
      const subOrders=await tx.subOrders.findMany({
        where:{orderId:order.id,...(supplierScope?{supplierId:supplierScope}:{}),...(subOrderId?{id:subOrderId}:{})},
        select:{id:true,status:true,trackingNumber:true,estimatedDelivery:true,trackingHistory:{
          where:{status:{not:'gps_ping'}},orderBy:[{trackedAt:'desc'},{id:'desc'}],
          select:{id:true,status:true,location:true,note:true,lat:true,lng:true,accuracy:true,speed:true,trackedAt:true}
        }},
        orderBy:[{createdAt:'asc'},{id:'asc'}]
      })
      if(subOrderId&&!subOrders.length)return {status:404 as const}
      return {status:200 as const,order,subOrders}
    })
    if(result.status!==200)return NextResponse.json({error:result.status===403?'Not authorized':'Order or shipment not found'},{status:result.status,headers:{'Cache-Control':'private, no-store'}})
    const {order,subOrders}=result

    const data = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      subOrders: subOrders.map(so => {
        const history = so.trackingHistory
        const latest = history[0]
        return {
          id: so.id,
          status: so.status,
          trackingNumber: so.trackingNumber,
          estimatedDelivery: so.estimatedDelivery?.toISOString() || null,
          latest: latest
            ? {
                status: latest.status,
                location: latest.location,
                note: latest.note,
                lat: latest.lat,
                lng: latest.lng,
                accuracy: latest.accuracy,
                speed: latest.speed,
                trackedAt: latest.trackedAt.toISOString(),
              }
            : null,
          timeline: history.map(t => ({
            id: t.id,
            status: t.status,
            location: t.location,
            note: t.note,
            lat: t.lat,
            lng: t.lng,
            speed: t.speed,
            trackedAt: t.trackedAt.toISOString(),
          })),
        }
      }),
    }

    return NextResponse.json({ success: true, data },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Order tracking GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const body = await request.json()
    const { subOrderId, lat, lng, accuracy, speed, status, note, driverSessionId } = body

    if (!subOrderId || typeof lat !== 'number' || typeof lng !== 'number') {
      return NextResponse.json({ error: 'subOrderId, lat and lng are required' }, { status: 400 })
    }

    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'order-track', 30, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    // Verify the sub-order belongs to this order
    const subOrder = await db.subOrders.findFirst({
      where: { id: subOrderId, orderId: id },
    })
    if (!subOrder) {
      return NextResponse.json({ error: 'Sub-order not found in this order' }, { status: 404 })
    }

    // SECURITY: only the assigned supplier can push location. subOrders.supplierId
    // is a supplierProfiles.id (NOT a users.id) — resolve the caller's real
    // profile id and compare like-for-like (same trap the GET handler fixes).
    let isAssignedSupplier = false
    if (auth.user.userType === 'supplier') {
      const profile = await db.supplierProfiles.findUnique({
        where: { userId: auth.user.id },
        select: { id: true },
      })
      isAssignedSupplier = Boolean(profile && subOrder.supplierId === profile.id)
    }
    if (!isAssignedSupplier && auth.user.userType !== 'admin') {
      return NextResponse.json({ error: 'Only the assigned supplier can push tracking' }, { status: 403 })
    }

    // SECURITY: only real sub-order statuses can be written
    const VALID_STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned']
    if (status && !VALID_STATUSES.includes(status)) {
      return NextResponse.json({ error: `Invalid status — must be one of: ${VALID_STATUSES.join(', ')}` }, { status: 400 })
    }

    const tracking = await db.orderTracking.create({
      data: {
        subOrderId,
        status: status || subOrder.status,
        location: typeof body.location === 'string' ? body.location : null,
        note: note || null,
        lat,
        lng,
        accuracy: typeof accuracy === 'number' ? accuracy : null,
        speed: typeof speed === 'number' ? speed : null,
        driverSessionId: driverSessionId || null,
      },
    })

    // Update sub-order status if a new status was provided
    if (status && status !== subOrder.status) {
      await db.subOrders.update({
        where: { id: subOrderId },
        data: { status, updatedAt: new Date() },
      })

      // Dispatch real milestone and delivery notifications to buyer
      const parentOrder = await db.orders.findUnique({ where: { id }, select: { buyerId: true, orderNumber: true } })
      if (parentOrder) {
        // Task 66: per-shipment events carry THAT shipment's id for deep-links.
        await notifyOrderMilestone(parentOrder.buyerId, parentOrder.orderNumber, status, id, subOrderId)
        if (status === 'shipped' && subOrder.trackingNumber) {
          await notifyDeliveryDispatch(parentOrder.buyerId, parentOrder.orderNumber, 'the supplier', subOrder.trackingNumber, id, subOrderId)
        }
      }

      // SECURITY: delivery NEVER changes payment status. An order is 'paid'
      // only when a verified payment (gateway/webhook/bank confirmation)
      // records it — otherwise anyone marking items delivered would mint
      // free purchases.
    }

    return NextResponse.json({ success: true, data: tracking }, { status: 201 })
  } catch (error) {
    console.error('Order tracking POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
