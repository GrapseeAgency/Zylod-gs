import {exactShippingGoodsSubtotal,type ShippingGoodsBasis} from './shipping'

/** Only new ordinary orders with fully representable original inputs use this
 * rule. Keep four-place merchandise, then round the total ONCE to BDT poisha. */
export const ordinaryTotalRule='ordinary_aggregate_bdt_v1' as const
export function recordedGoodsTicks(value:number):number|null{
  if(!Number.isFinite(value)||value<0||value>Number.MAX_SAFE_INTEGER/10000)return null
  const fixed=value.toFixed(4),n=Number(fixed.replace('.',''))
  return Number(fixed)===value&&Number.isSafeInteger(n)?n:null
}
export function settleGoodsTicks(ticks:number):number{
  return (Math.floor(ticks/100)+(ticks%100>=50?1:0))/100
}
function centsAsTicks(x:number){
  const t=recordedGoodsTicks(x)
  return t!==null&&t%100===0?t:null
}
export function exactOrdinaryAmounts(lines:ReadonlyArray<ShippingGoodsBasis>,charges:readonly number[]=[],reductions:readonly number[]=[]){
  const goods=exactShippingGoodsSubtotal(lines)
  if(goods===null)return null
  let ticks=recordedGoodsTicks(goods)
  if(ticks===null)return null
  for(const fee of charges){const x=centsAsTicks(fee);if(x===null||!Number.isSafeInteger(ticks+x))return null;ticks+=x}
  for(const reduction of reductions){const x=centsAsTicks(reduction);if(x===null||x>ticks)return null;ticks-=x}
  const raw=ticks/10000
  return recordedGoodsTicks(raw)===ticks?{raw,payable:settleGoodsTicks(ticks)}:null
}
export function recordedOrdinaryMoney(value:number,exact:boolean){
  const ticks=exact?recordedGoodsTicks(value):null
  return ticks===null?Math.round(value*100)/100:settleGoodsTicks(ticks)
}

/** Preserve any separately recorded, non-reconstructible cart total. An estimate
 * is not authority to replace old adjustments with today's unadjusted catalog terms. */
export function reviewedCartAmounts(items:ReadonlyArray<ShippingGoodsBasis&{totalPrice?:number|null}>,fees:readonly number[]=[],discounts:readonly number[]=[]){
  if(items.some(i=>i.totalPrice!=null&&i.totalPrice!==i.quantity*i.unitPrice&&i.totalPrice!==exactOrdinaryAmounts([i])?.raw))return null
  return exactOrdinaryAmounts(items,fees,discounts)
}
