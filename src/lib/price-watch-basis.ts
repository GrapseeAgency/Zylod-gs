import { isUsableReviewedPurchaseBasis, normalizeReviewedPurchaseBasis, validReviewedPurchaseBasisDigits } from './purchase-basis-precondition'
export type WatchBasis={unit:string;baseUnit:string;bundleSize:number|null}
export function watchBasis(product:{unit:string;bundleSize:number|null}|null|undefined):WatchBasis|null {
  if(!isUsableReviewedPurchaseBasis(product))return null
  const {unit,bundleSize}=normalizeReviewedPurchaseBasis(product)
  return {unit:bundleSize===null?unit:'bundle',baseUnit:unit,bundleSize}
}
export function recordedWatchBasis(watch:{targetBaseUnit:string|null;targetBundleSize:number|null}) {
  return watch.targetBaseUnit ? watchBasis({unit:watch.targetBaseUnit,bundleSize:watch.targetBundleSize}) : null
}
export function compareWatchBases(a:WatchBasis|null,b:WatchBasis|null) {
  return !a||!b?'unknown':a.baseUnit===b.baseUnit&&a.bundleSize===b.bundleSize?'same_basis':'changed_basis'
}
export function reviewedWatchBasis(raw:unknown,originalSize:unknown):WatchBasis|null {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
  const v=raw as Record<string,unknown>
  if(typeof v.baseUnit!=='string'||v.baseUnit.length>100||!(v.bundleSize===null||typeof v.bundleSize==='number'&&v.bundleSize>1))return null
  const value={unit:v.baseUnit,bundleSize:v.bundleSize}
  const result=watchBasis(value)
  return result&&v.unit===result.unit&&validReviewedPurchaseBasisDigits(originalSize,value)?result:null
}
export const watchBasisConflict={error:'The original and current purchase terms cannot be matched. Review the current listing before creating a new watch.',code:'price_watch_basis_changed'}
