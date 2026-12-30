import { exactPurchaseQuantity } from './purchase-quantity'
import { isUsableReviewedPurchaseBasis } from './purchase-basis-precondition'

type Tier = { minQty:number; maxQty:number|null; pricePerUnit:number }
type Listing = {
  currency:string; unit:string; bundleSize:number|null; moq:number; maxOrderQty:number|null;
  stockQuantity:number; basePrice:number; priceTiers:Tier[];
  variants:{stockQuantity:number;priceOverride:number|null}[];
}

/** Search can show a quote for the MOQ only when a single purchasable SKU can supply it. */
export function searchListingTerms(p:Listing,priceAtMinimum:number) {
  const ceiling=Math.min(10000,p.maxOrderQty??10000,p.stockQuantity)
  const valid=p.currency==='BDT'&&isUsableReviewedPurchaseBasis(p)&&exactPurchaseQuantity(p.moq)!==null&&
    Number.isFinite(ceiling)&&ceiling>=p.moq
  const prices=!valid?[]:p.variants.length ?
    p.variants.filter(v=>Number.isFinite(v.stockQuantity)&&v.stockQuantity>=p.moq)
      .map(v=>v.priceOverride??priceAtMinimum) : [priceAtMinimum]
  const available=prices.length>0&&prices.every(price=>exactPurchaseQuantity(price)!==null)
  const min=available?prices.reduce((a,b)=>Math.min(a,b)):null
  const max=available?prices.reduce((a,b)=>Math.max(a,b)):null
  // A finite tier never extends indefinitely. Also respect the MOQ, per-line
  // limit, current listed stock and seller's maximum, not just the tier's start.
  const savings=available&&!p.variants.length&&p.basePrice>0 ? p.priceTiers.flatMap(t=>{
    const from=Math.max(p.moq,t.minQty),through=Math.min(ceiling,t.maxQty??ceiling)
    if(!Number.isFinite(from)||!Number.isFinite(through)||from>through||!(t.pricePerUnit>0&&t.pricePerUnit<p.basePrice))return []
    return [{price:t.pricePerUnit,from,through,percent:Math.floor((p.basePrice-t.pricePerUnit)*100/p.basePrice+1e-10)}]
  }).sort((a,b)=>a.price-b.price||a.from-b.from)[0] : undefined
  return {available,min,max,savings,goods:available&&!p.variants.length?Math.round(priceAtMinimum*p.moq*100)/100:null}
}
