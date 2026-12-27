import type {RecordedPurchaseBasis} from '@/lib/recorded-purchase-basis'
export type ReviewOrderItem = {
  id:string; productId:string; quantity:number; purchaseBasis?:RecordedPurchaseBasis|null
  product?:{id:string;name:string;thumbnailUrl?:string|null}|null
  variant?:{variantName?:string;variantValue?:string;sku?:string|null}|null
}
export type ReviewShipment = {
  id:string;status:string;supplier?:{companyName?:string|null}|null;trackingNumber?:string|null
  tracking?:{id:string;status:string;trackedAt:string;location?:string|null;note?:string|null}[]
  items?:ReviewOrderItem[]
}
export type ReviewOrder = {id:string;orderNumber:string;subOrders:ReviewShipment[]}
export type ReviewLine = ReviewOrderItem & {shipment:ReviewShipment}

export function deliveredReviewLines(order:ReviewOrder|null|undefined):ReviewLine[]{
  return (order?.subOrders??[]).filter(s=>s.status==='delivered').flatMap(shipment=>(shipment.items??[]).map(item=>({...item,shipment})))
}
export function reviewableProducts(order:ReviewOrder|null|undefined) {
  const grouped=new Map<string,ReviewLine[]>()
  for(const line of deliveredReviewLines(order)){
    const id=line.productId||line.product?.id
    if(id){const prior=grouped.get(id)??[];prior.push(line);grouped.set(id,prior)}
  }
  return Array.from(grouped,([id,lines])=>({id,lines}))
}
