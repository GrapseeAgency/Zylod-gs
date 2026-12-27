import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit } from '@/lib/rate-limit'
import { routeDriverToDestination } from '@/lib/delivery-routing'
import {recordedDeliveryDestination} from '@/lib/addresses'
import {deliveryPositionState,terminalDeliveryStatuses,validDeliveryCoordinates,type DeliveryPositionState} from '@/lib/delivery-position'

/**
 * GET /api/delivery/orders/[orderId]/live — live delivery tracking feed
 *
 * Access: the order's buyer, an admin, or a driver with an active
 * assignment on one of the order's sub-orders.
 *
 * Response is 100% real:
 *  - legs[] one per sub-order with an ACTIVE delivery assignment, carrying
 *    the driver's latest persisted GPS ping (orderTracking rows written by
 *    the driver's phone via POST /api/delivery/suborders/[id]/location).
 *  - destination from immutable order-time recorded coordinates — null (with an
 *    honest note) when the address was never geocoded.
 *  - routing distance/ETA from the OSRM-compatible service; when routing is
 *    unavailable the straight-line distance is returned explicitly labeled
 *    and no ETA is provided. Nothing is ever fabricated.
 *  - live:false with a machine-readable reason when there is nothing to
 *    track (no active assignment = no live delivery for this order yet).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await params

  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  const rl = checkRateLimit(request, 'delivery-live', 60, 60_000)
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfter ?? 60) } }
    )
  }

  try {
    const order = await db.orders.findUnique({
      where: { id: orderId },
      include: {
        subOrders: { select: { id: true, status: true } },
      },
    })
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    const assignments = await db.deliveryAssignments.findMany({
      where: { subOrderId: { in: order.subOrders.filter(so=>!terminalDeliveryStatuses.includes(so.status)).map((so) => so.id) }, status: 'active' },
      include: {
        driver: { select: { id: true, email: true, phone: true } },
        subOrder: { select: { id: true, status: true } },
      },
    })

    const isAssignedDriver = assignments.some((a) => a.driverId === auth.user?.id)
    const isBuyer = order.buyerId === auth.user?.id
    const isAdmin = auth.user?.userType === 'admin'
    if (!isBuyer && !isAdmin && !isAssignedDriver) {
      return NextResponse.json(
        { error: 'Not authorized to view this delivery' },
        { status: 403 }
      )
    }

    if (assignments.length === 0) {
      return NextResponse.json({
        live: false,trackingStatus:'inactive',observedAt:new Date().toISOString(),
        reason: 'no_active_delivery',
        message:
          'No driver is currently assigned to a live delivery on this order, so there is no live location to show.',
        orderNumber: order.orderNumber,
      },{headers:{'Cache-Control':'private, no-store'}})
    }

    const statusRank: Record<string, number> = {
      pending: 0, confirmed: 1, packed: 2, shipped: 3, delivered: 4, cancelled: 5, returned: 6,
    }

    // Scope the position to the actual active assignment session. A new
    // driver starts without a location; a same-driver retry preserves it.
    const observations=await Promise.all(assignments.map(async a=>({a,ping:await db.orderTracking.findFirst({where:{subOrderId:a.subOrderId,driverSessionId:a.id,status:'gps_ping'},orderBy:[{trackedAt:'desc'},{id:'desc'}]})})))
    const observedAt=new Date()
    const legs:Array<{subOrderId:string;assignmentId:string;assignedAt:string;status:string;driver:{id:string;name:string};positionState:DeliveryPositionState;latestPing:{lat:number;lng:number;accuracy:number|null;speed:number|null;heading:number|null;recordedAt:string}|null}>=[]
    for(const {a,ping} of observations){
      const valid=!!ping&&validDeliveryCoordinates(ping.lat,ping.lng)
      const state=deliveryPositionState(valid&&ping?ping.trackedAt.toISOString():null,observedAt.getTime())
      legs.push({subOrderId:a.subOrderId,assignmentId:a.id,assignedAt:a.assignedAt.toISOString(),status:a.subOrder.status,
        driver:{id:a.driver.id,name:a.driver.email?.split('@')[0]||a.driver.phone||`Driver ${a.driverId.slice(-4)}`},
        positionState:state,latestPing:valid&&ping&&state!=='waiting_for_position'?{lat:ping.lat as number,lng:ping.lng as number,accuracy:ping.accuracy,speed:ping.speed,heading:null,recordedAt:ping.trackedAt.toISOString()}:null})
    }
    const candidates=legs.filter(l=>l.latestPing).sort((a,b)=>b.latestPing!.recordedAt.localeCompare(a.latestPing!.recordedAt)||a.subOrderId.localeCompare(b.subOrderId))
    const selected=candidates[0]??null
    const trackingStatus=selected?.positionState??'waiting_for_position'
    const notes:string[]=[]
    if(!selected)notes.push('No usable driver position has been recorded for the active assignments yet.')
    if(legs.some(l=>l.positionState==='stale'))notes.push('At least one driver position is older than five minutes and is last known, not current.')
    if(legs.some(l=>l.positionState==='waiting_for_position')&&selected)notes.push('Some assigned shipments have not reported a usable driver position yet.')
    const destination=recordedDeliveryDestination(order.shippingAddressSnapshot)
    if(!destination)notes.push('This order has no recorded order-time map coordinates. A current address-book entry is not the historical delivery destination.')
    let routing:Awaited<ReturnType<typeof routeDriverToDestination>>|null=null
    if(selected?.latestPing&&selected.positionState==='fresh'&&destination){
      routing=await routeDriverToDestination(selected.latestPing.lat,selected.latestPing.lng,destination.lat,destination.lng)
      if(routing.routingNote)notes.push(routing.routingNote)
    }
    if(trackingStatus==='stale')notes.push('Route and ETA are unavailable until a fresh driver location is recorded.')
    legs.sort((x,y)=>(statusRank[y.status]??0)-(statusRank[x.status]??0)||x.subOrderId.localeCompare(y.subOrderId))
    // Legacy live means an active assignment exists, NOT that any position
    // is fresh. New clients display the explicit tracking/position state.
    return NextResponse.json({live:true,trackingStatus,observedAt:observedAt.toISOString(),positionSubOrderId:selected?.subOrderId??null,orderNumber:order.orderNumber,legs,destination,
      routing:routing?{distanceM:routing.route?.distanceM??null,durationS:routing.route?.durationS??null,geometry:routing.route?.geometry??null,straightLineM:routing.straightLineM,provider:routing.route?.provider??null}:null,notes},
      {headers:{'Cache-Control':'private, no-store'}})

  } catch (err) {
    console.error('Live delivery GET error:', err)
    return NextResponse.json(
      { error: 'Failed to load live delivery data' },
      { status: 500 }
    )
  }
}
