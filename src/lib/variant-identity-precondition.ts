/** Actual option identity for an already selected variant ID. No substitution,
 * guessed SKU or price is authorized by this optional expectation. */
export interface ReviewedVariantIdentity {variantName:string;variantValue:string;sku:string|null}
export function normalizeReviewedVariantIdentity(x:ReviewedVariantIdentity):ReviewedVariantIdentity{
  // Matches the established seller variant identity comparison: blank SKU and
  // null are equivalent absence; exact recorded variant labels stay intact.
  return {variantName:x.variantName,variantValue:x.variantValue,sku:x.sku?.trim()||null}
}
export function isRecordedReviewedVariantIdentity(value:unknown):value is ReviewedVariantIdentity{
  if(!value||typeof value!=='object')return false
  const x=value as ReviewedVariantIdentity
  return typeof x.variantName==='string'&&x.variantName.trim().length>0&&typeof x.variantValue==='string'&&x.variantValue.trim().length>0&&(x.sku===null||typeof x.sku==='string')
}
export class VariantIdentityChangedError extends Error {
  readonly code='VARIANT_IDENTITY_CHANGED'
  constructor(readonly productId:string,readonly variantId:string,readonly quantity:number,readonly expectedVariantIdentity:ReviewedVariantIdentity,readonly currentVariantIdentity:ReviewedVariantIdentity){
    super('The selected product option changed. Review the current variant name, value and SKU before placing this order.')
    this.name='VariantIdentityChangedError'
  }
  response(){return {error:this.message,code:this.code,productId:this.productId,variantId:this.variantId,quantity:this.quantity,expectedVariantIdentity:this.expectedVariantIdentity,currentVariantIdentity:this.currentVariantIdentity}}
}
export function assertReviewedVariantIdentity(productId:string,variantId:string,quantity:number,expected:ReviewedVariantIdentity|undefined,recorded:ReviewedVariantIdentity){
  if(!expected)return
  const a=normalizeReviewedVariantIdentity(expected),b=normalizeReviewedVariantIdentity(recorded)
  if(a.variantName!==b.variantName||a.variantValue!==b.variantValue||a.sku!==b.sku)throw new VariantIdentityChangedError(productId,variantId,quantity,a,b)
}
