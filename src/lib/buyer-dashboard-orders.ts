import {db} from './db'
import {originalPickingIdentity,recordedOrderPickingIndex} from './order-picking-identity'
import {overallOrderStatus} from './order-overall-status'

/** Eight complete order summaries: count every line and every distinct ordered supplier.
 * Hydrate one representative line per shipment solely to recognize a true single-line order. */
export async function recentBuyerDashboardOrders(buyerId:string){
  return db.$transaction(async tx=>{
    const rows=await tx.orders.findMany({where:{buyerId},orderBy:[{placedAt:'desc'},{id:'desc'}],take:8,
      select:{id:true,orderNumber:true,totalAmount:true,paymentStatus:true,placedAt:true,financialSnapshot:true,
        subOrders:{select:{id:true,supplierId:true,status:true,_count:{select:{items:true}},
          items:{take:1,orderBy:{id:'asc'},select:{id:true,quantity:true,unitPrice:true,totalPrice:true}}}}}})
    const ids=[...new Set(rows.flatMap(o=>o.subOrders.map(so=>so.supplierId)))]
    const profiles=ids.length?await tx.supplierProfiles.findMany({where:{id:{in:ids}},select:{id:true,companyName:true}}):[]
    const names=new Map(profiles.map(p=>[p.id,p.companyName]))
    return rows.map(o=>{
      const itemCount=o.subOrders.reduce((n,s)=>n+s._count.items,0)
      const owner=itemCount===1?o.subOrders.find(s=>s._count.items===1):null
      const singleLine=owner?.items[0]?originalPickingIdentity(recordedOrderPickingIndex(o.financialSnapshot),owner,owner.items[0]):null
      const supplierIds=[...new Set(o.subOrders.map(s=>s.supplierId))]
      const singleSupplierName=supplierIds.length===1?names.get(supplierIds[0])??null:null
      const statuses=new Map<string,number>()
      for(const so of o.subOrders)statuses.set(so.status,(statuses.get(so.status)??0)+1)
      const shipmentStates=[...statuses].sort(([a],[b])=>a.localeCompare(b)).map(([status,count])=>({status,count}))
      return {id:o.id,orderNumber:o.orderNumber,date:o.placedAt.toISOString(),status:o.paymentStatus,paymentStatus:o.paymentStatus,totalAmount:o.totalAmount,
        itemCount,supplierCount:supplierIds.length,singleSupplierName,singleLine,shipmentCount:o.subOrders.length,shipmentStates,
        fulfillmentStatus:o.subOrders.length?overallOrderStatus(o.subOrders.map(s=>s.status)):null,
        // Older clients receive truthful textual fallbacks, never today's catalog product, option or image.
        summary:singleLine?[singleLine.productName,singleLine.variantLabel].filter(Boolean).join(' · '):itemCount===1?'1 order line':itemCount+' order lines',
        supplier:singleSupplierName??(supplierIds.length===1?'1 supplier':supplierIds.length+' suppliers'),thumbnailUrl:null}
    })
  })
}
