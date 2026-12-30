/** Original labels for packing a recorded shipment. Never infer an ordered
 * option or sales SKU from the current catalog, price or list position. */
export type OrderPickingIdentity={
  evidence:'order_time';productName:string;variantLabel:string|null
  optionEvidence:'recorded_option'|'listing_only'|'unknown'
  productSku:string|null;variantSku:string|null;recordedSku:string|null
}
type Captured={shipmentId:string;supplierId:string;quantity:number;unitPrice:number;totalPrice:number;identity:OrderPickingIdentity}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const nonempty=(v:unknown)=>typeof v==='string'&&v.trim()?v:null
export function recordedOrderPickingIndex(raw:string|null):Map<string,Captured> {
  const out=new Map<string,Captured>(),seen=new Set<string>()
  if(!raw)return out
  try{
    const root:unknown=JSON.parse(raw)
    if(!record(root)||(root.version!==1&&root.version!==2)||!Array.isArray(root.shipments))return out
    for(const shipment of root.shipments){
      if(!record(shipment)||typeof shipment.id!=='string'||typeof shipment.supplierId!=='string'||!Array.isArray(shipment.items))continue
      for(const line of shipment.items){
        if(!record(line)||typeof line.id!=='string')continue
        if(seen.has(line.id)){out.delete(line.id);continue}
        seen.add(line.id)
        const productName=nonempty(line.productName)??nonempty(line.name),variantLabel=nonempty(line.variant)
        if(!productName||typeof line.quantity!=='number'||!Number.isFinite(line.quantity)||typeof line.unitPrice!=='number'||!Number.isFinite(line.unitPrice)||typeof line.totalPrice!=='number'||!Number.isFinite(line.totalPrice))continue
        out.set(line.id,{shipmentId:shipment.id,supplierId:shipment.supplierId,quantity:line.quantity,unitPrice:line.unitPrice,totalPrice:line.totalPrice,
          identity:{evidence:'order_time',productName,variantLabel,optionEvidence:variantLabel?'recorded_option':line.variant===null?'listing_only':'unknown',
            productSku:root.version===2?nonempty(line.productSku):null,variantSku:root.version===2?nonempty(line.variantSku):null,recordedSku:nonempty(line.sku)}})
      }
    }
  }catch{return new Map()}
  return out
}
export function originalPickingIdentity(index:ReadonlyMap<string,Captured>,shipment:{id:string;supplierId:string},line:{id:string;quantity:number;unitPrice:number;totalPrice:number}) {
  const match=index.get(line.id)
  return match&&match.shipmentId===shipment.id&&match.supplierId===shipment.supplierId&&match.quantity===line.quantity&&match.unitPrice===line.unitPrice&&match.totalPrice===Math.round(line.totalPrice*100)/100?match.identity:null
}
