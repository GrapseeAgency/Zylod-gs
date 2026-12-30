import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {buyerOverallStatusSql} from '@/lib/buyer-order-history-page'
import {overallOrderStatus} from '@/lib/order-overall-status'
import {positivePageParam} from '@/lib/procurement-history-page'

const statuses=new Set(['pending','confirmed','packed','shipped','delivered','cancelled','returned','partial','processing'])
/** A notice is historical text; any attached status is the current status of a
 * recorded buyer purchase or its explicitly linked shipment, not the status
 * when the notice was written. Non-order references remain notice-only. */
export async function GET(request:NextRequest){
  try{
    const auth=await authenticateRequest(request)
    if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
    const params=request.nextUrl.searchParams,owner=auth.user.id
    const page=positivePageParam(params.get('page'),1,20_000_000),limit=positivePageParam(params.get('limit'),20,50)
    const filter=(params.get('status')||'').trim()
    if(filter&&filter!=='all'&&!statuses.has(filter))return NextResponse.json({error:'Unsupported shipment status.'},{status:400})
    const filterSql=!filter||filter==='all'?Prisma.empty:filter==='processing'?Prisma.sql`WHERE projectedStatus IN ('pending','confirmed','packed')`:Prisma.sql`WHERE projectedStatus=${filter}`
    // Select and count the matching scope before hydrating a page. When a
    // shipment reference exists, a stale reference cannot pick a sibling.
    const scope=Prisma.sql`WITH scoped AS (
      SELECT n.id AS id,n.createdAt AS createdAt,
        CASE WHEN o.id IS NULL THEN NULL
          WHEN n.relatedShipmentId IS NOT NULL THEN target.status
          WHEN NOT EXISTS(SELECT 1 FROM subOrders s0 WHERE s0.orderId=o.id) THEN NULL
          ELSE ${buyerOverallStatusSql} END AS projectedStatus
      FROM notifications n LEFT JOIN orders o ON o.id=n.relatedEntityId AND o.buyerId=${owner}
      LEFT JOIN subOrders target ON target.id=n.relatedShipmentId AND target.orderId=o.id
      WHERE n.userId=${owner} AND n.type='order'
    )`
    const result=await db.$transaction(async tx=>{
      const count=await tx.$queryRaw<{total:bigint}[]>(Prisma.sql`${scope} SELECT count(*) AS total FROM scoped ${filterSql}`)
      const ids=(await tx.$queryRaw<{id:string}[]>(Prisma.sql`${scope} SELECT id FROM scoped ${filterSql} ORDER BY createdAt DESC,id ASC LIMIT ${limit} OFFSET ${(page-1)*limit}`)).map(r=>r.id)
      const notices=await tx.notifications.findMany({where:{id:{in:ids},userId:owner},select:{id:true,type:true,title:true,body:true,createdAt:true,isRead:true,relatedEntityId:true,relatedShipmentId:true}})
      const orders=await tx.orders.findMany({where:{buyerId:owner,id:{in:[...new Set(notices.flatMap(n=>n.relatedEntityId?[n.relatedEntityId]:[]))]}},select:{
        id:true,orderNumber:true,totalAmount:true,placedAt:true,subOrders:{select:{id:true,status:true,supplierId:true}},
      }})
      const supplierIds=[...new Set(orders.flatMap(o=>o.subOrders.map(sh=>sh.supplierId)))]
      const suppliers=await tx.supplierProfiles.findMany({where:{id:{in:supplierIds}},select:{id:true,companyName:true}})
      const supplierNames=new Map(suppliers.map(s=>[s.id,s.companyName]))
      const byNotice=new Map(notices.map(n=>[n.id,n])),byOrder=new Map(orders.map(o=>[o.id,o]))
      const data=ids.map(id=>{
        const n=byNotice.get(id)!,o=n.relatedEntityId?byOrder.get(n.relatedEntityId):null
        const observed=o?.subOrders??[],related=n.relatedShipmentId?observed.find(s=>s.id===n.relatedShipmentId):null
        const shipments=n.relatedShipmentId?(related?[related]:[]):observed
        const counts=new Map<string,number>();for(const s of shipments)counts.set(s.status,(counts.get(s.status)??0)+1)
        return {id:n.id,type:n.type,title:n.title,message:n.body,timestamp:n.createdAt.toISOString(),isRead:n.isRead,relatedId:n.relatedEntityId,
          order:o?{orderId:o.id,orderNumber:o.orderNumber,totalAmount:o.totalAmount,placedAt:o.placedAt.toISOString(),
            status:!shipments.length?null:related?related.status:overallOrderStatus(shipments.map(s=>s.status)),
            statusEvidence:!shipments.length?'unknown':related?'linked_shipment':'order_shipments',
            shipmentId:related?.id??null,shipmentCount:shipments.length,
            shipmentSummary:[...counts].sort(([a],[b])=>a.localeCompare(b)).map(([status,count])=>({status,count})),
            supplierName:shipments.length===1?supplierNames.get(shipments[0].supplierId)??null:null,
          }:null}
      })
      const total=Number(count[0].total)
      return {data,pagination:{page,limit,total,totalPages:Math.ceil(total/limit)}}
    })
    return NextResponse.json({success:true,...result})
  }catch(e){console.error('Order updates GET error:',e);return NextResponse.json({error:'Internal server error'},{status:500})}
}
