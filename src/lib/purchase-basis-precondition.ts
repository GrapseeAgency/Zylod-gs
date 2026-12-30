import { matchesRecordedDecimalDigits } from './ordinary-price-precondition'
import { purchasableUnitLabel } from './settlement-display'

/** Actual recorded purchasing unit and pack size, not a per-piece guess.
 * Schema and order snapshots already treat null/1 as the same plain unit. */
export interface ReviewedPurchaseBasis { unit:string; bundleSize:number|null }
export function normalizeReviewedPurchaseBasis(basis:ReviewedPurchaseBasis):ReviewedPurchaseBasis {
  return {unit:basis.unit,bundleSize:basis.bundleSize===1?null:basis.bundleSize}
}
export function validReviewedPurchaseBasisDigits(raw:unknown,basis:ReviewedPurchaseBasis):boolean {
  return basis.bundleSize===null || matchesRecordedDecimalDigits(raw,basis.bundleSize)
}
export function isRecordedPurchaseBasis(value:unknown):value is ReviewedPurchaseBasis{
  if(!value||typeof value!=='object')return false
  const x=value as ReviewedPurchaseBasis
  return typeof x.unit==='string'&&x.unit.length>0&&(x.bundleSize===null||typeof x.bundleSize==='number'&&Number.isFinite(x.bundleSize))
}

/** New review surfaces must not label invalid historical recorded pack counts
 * below one as plain units. Legacy rows are not modified, and the optional
 * authoritative comparison above still preserves their actual digits. */
export function isUsableReviewedPurchaseBasis(value:unknown):value is ReviewedPurchaseBasis{
  return isRecordedPurchaseBasis(value)&&value.unit.trim().length>0&&(value.bundleSize===null||value.bundleSize>=1)
}
export const unsupportedPurchaseBasisMessage = 'Recorded purchase basis is unavailable. Ask the supplier to clarify the unit or pack before purchasing.'

export function reviewedPurchaseUnitLabel(value:unknown):string {
  if(!isUsableReviewedPurchaseBasis(value))return 'Unavailable purchase basis'
  if(value.bundleSize!==null&&value.bundleSize>1&&Number(value.bundleSize.toFixed(2))!==value.bundleSize)
    return `bundle (${String(value.bundleSize)} ${value.unit})`
  return purchasableUnitLabel(value.unit,value.bundleSize)
}

export class PurchaseBasisChangedError extends Error {
  readonly code='PURCHASE_BASIS_CHANGED'
  constructor(readonly productId:string,readonly variantId:string|null,readonly quantity:number,readonly expectedPurchaseBasis:ReviewedPurchaseBasis,readonly currentPurchaseBasis:ReviewedPurchaseBasis){
    super('The purchasable unit or pack changed. Review the current purchase basis and requested quantity before placing this order.')
    this.name='PurchaseBasisChangedError'
  }
  response(){return {error:this.message,code:this.code,productId:this.productId,variantId:this.variantId,quantity:this.quantity,expectedPurchaseBasis:this.expectedPurchaseBasis,currentPurchaseBasis:this.currentPurchaseBasis}}
}

/** No conversion: the exact requested quantity always stays in the reviewed
 * purchasing unit. Optional expectation checked before checkout mutation. */
export function assertReviewedPurchaseBasis(productId:string,variantId:string|null,quantity:number,expected:ReviewedPurchaseBasis|undefined,recorded:ReviewedPurchaseBasis){
  if(!expected)return
  const a=normalizeReviewedPurchaseBasis(expected),b=normalizeReviewedPurchaseBasis(recorded)
  if(a.unit!==b.unit||a.bundleSize!==b.bundleSize)throw new PurchaseBasisChangedError(productId,variantId,quantity,a,b)
}
