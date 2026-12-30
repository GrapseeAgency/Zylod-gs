import {watchBasis,type WatchBasis} from './price-watch-basis'
export type AlertBasis=WatchBasis
export function listingAlertBasis(unit:string,bundleSize:number|null){return watchBasis({unit,bundleSize})}
export function alertBasisLabel(basis:AlertBasis|null|undefined,t:(s:string)=>string,number:(n:number)=>string):string|null{
  if(!basis?.unit||!basis.baseUnit)return null
  if(basis.bundleSize===null)return basis.unit
  if(basis.unit!=='bundle'||!Number.isFinite(basis.bundleSize)||basis.bundleSize<=1)return null
  return t('Bundle')+' ('+number(basis.bundleSize)+' '+basis.baseUnit+')'
}
