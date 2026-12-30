import { overallOrderStatus } from './order-overall-status'

type Tracking = {id:string;status:string;location:string|null;note:string|null;trackedAt:string}
export type TimelineShipment = {
  id:string; supplierId:string; supplier:{companyName:string}|null; status:string;
  trackingNumber:string|null; receiptConfirmed:boolean; receiptConfirmedAt:string|null; tracking:Tracking[];
}
type Order = {id:string;orderNumber:string;placedAt:string;subOrders:TimelineShipment[]}
export type ShipmentTimelineEvent = {
  id:string;recordId:string;source:'order_placed'|'shipment_status'|'tracking'|'buyer_receipt';
  stage:string;shipmentId:string|null;supplierId:string|null;supplierName:string|null;trackingNumber:string|null;
  location:string|null;note:string|null;timestamp:string|null;status:'completed'|'current';title:string;description:string;icon:string;
}
const timestamp = (value:string|null) => value && Number.isFinite(Date.parse(value)) ? value : null
const human = (raw:string) => raw.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase())

/** A current shipment status is not a historical event; inclusion of a
 * delivered status or a scan says nothing about a buyer signature or receipt. */
export function recordedShipmentEvents(shipment:TimelineShipment):ShipmentTimelineEvent[] {
  const scope = {shipmentId:shipment.id,supplierId:shipment.supplierId,supplierName:shipment.supplier?.companyName??null,trackingNumber:shipment.trackingNumber}
  const events:ShipmentTimelineEvent[] = [{
    ...scope,id:'shipment-'+shipment.id,recordId:shipment.id,source:'shipment_status',stage:shipment.status,
    title:'Recorded shipment status',description:human(shipment.status),timestamp:null,status:'current',icon:'package',note:null,location:null,
  }]
  for (const t of shipment.tracking) {
    events.push({...scope,id:'tracking-'+t.id,recordId:t.id,source:'tracking',stage:t.status,title:human(t.status),
      description:[t.location,t.note].filter(Boolean).join(' · ') || 'Tracking update recorded.',
      timestamp:timestamp(t.trackedAt),status:'completed',icon:'truck',note:t.note,location:t.location})
  }
  if (shipment.receiptConfirmed) {
    events.push({...scope,id:'buyer-receipt-'+shipment.id,recordId:shipment.id,source:'buyer_receipt',stage:'buyer_receipt_confirmed',
      title:'Buyer confirmed receipt',description:'The buyer confirmed receipt of this shipment.',timestamp:timestamp(shipment.receiptConfirmedAt),
      status:'completed',icon:'check-circle',note:null,location:null})
  }
  return events
}

export function recordedOrderTimeline(order:Order) {
  const events:ShipmentTimelineEvent[] = [{
    id:'placed-'+order.id,recordId:order.id,source:'order_placed',stage:'placed',shipmentId:null,supplierId:null,supplierName:null,trackingNumber:null,
    title:'Order placed',description:'Recorded order placement.',timestamp:timestamp(order.placedAt),status:'completed',icon:'clipboard-list',note:null,location:null,
  },...order.subOrders.flatMap(recordedShipmentEvents)]
  events.sort((a,b)=>{
    const at=a.timestamp?Date.parse(a.timestamp):null,bt=b.timestamp?Date.parse(b.timestamp):null
    return at===bt ? a.id.localeCompare(b.id) : at===null ? 1 : bt===null ? -1 : bt-at
  })
  return {orderId:order.id,orderNumber:order.orderNumber,status:overallOrderStatus(order.subOrders.map(s=>s.status)),
    shipmentCount:order.subOrders.length,supplierCount:new Set(order.subOrders.map(s=>s.supplierId)).size,events}
}
