import { explicitWholesaleHundredths } from './explicit-wholesale-decimal'
import { normalizeWholesaleNumber } from './wholesale-search-query'

export type ShippingRateDraft = { zoneId: string; methodId: string; weightMin: string; weightMax: string; price: string; freeAbove: string }
export type ShippingRateInput = { zoneId: string; methodId: string; weightMin: number; weightMax: number | null; price: number; freeAbove: number | null }
export const emptyShippingRateDraft: ShippingRateDraft = {zoneId:'',methodId:'',weightMin:'',weightMax:'',price:'',freeAbove:''}

/** Weight-band boundaries are kg, not BDT. Preserve the existing finite kg
 * precision rather than rounding a small product's band to whole cents. */
function exactBand(raw:string):number|null {
  const n=normalizeWholesaleNumber(raw)
  return n!==undefined && n<=100_000 ? n : null
}

export function parseShippingRateDraft(draft:ShippingRateDraft):ShippingRateInput|null {
  const min=exactBand(draft.weightMin),max=draft.weightMax.trim()==='' ? null : exactBand(draft.weightMax)
  const price=explicitWholesaleHundredths(draft.price,1_000_000)
  const free=draft.freeAbove.trim()==='' ? null : explicitWholesaleHundredths(draft.freeAbove,10_000_000)
  if(!draft.zoneId||!draft.methodId||min===null||price===null||
    (draft.weightMax.trim()!==''&&(max===null||max<=min))||
    (draft.freeAbove.trim()!==''&&free===null))return null
  return {zoneId:draft.zoneId,methodId:draft.methodId,weightMin:min,weightMax:max,price:price/100,freeAbove:free===null?null:free/100}
}

/** JSON numeric BDT price/threshold must preserve an explicitly entered
 * minor-unit amount. Existing historical fields are not rewritten. */
export const isExactBdtAmount=(n:number):boolean=>Number.isFinite(n)&&n>=0&&Number(n.toFixed(2))===n
