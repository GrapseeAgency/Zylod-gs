/** The current product's ordinary resolved unit price (variant/tier/base),
 * before existing historical commitments, promotions or coupons. This is
 * a reviewed precondition, not a price supplied by the buyer for charging. */
export function isReviewedOrdinaryUnitPrice(value:unknown):value is number {
  return typeof value==='number'&&Number.isFinite(value)&&value>0
}

/** Preserve existing off-grid historical price values without inventing a
 * rounding rule. Compare original decimal digits to the lossless canonical
 * decimal of the parsed server number; decimal aliases/trailing zeros are
 * equivalent, hidden excess digits that Float drops are not. */
function decimalIdentity(value:unknown):string|null {
  if(typeof value!=='number'&&typeof value!=='string')return null
  const m=/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value))
  if(!m)return null
  const fraction=m[2]??'',exponent=Number(m[3]??0)
  let digits=(m[1]+fraction).replace(/^0+/,'')
  if(!digits||!Number.isSafeInteger(exponent))return null
  const stripped=digits.replace(/0+$/,'')
  const shift=exponent-fraction.length+(digits.length-stripped.length)
  return Number.isSafeInteger(shift)?stripped+'e'+shift:null
}
export function matchesReviewedOrdinaryPriceDigits(original:unknown,value:number):boolean {
  const raw=decimalIdentity(original)
  return raw!==null&&raw===decimalIdentity(value)
}

export class OrdinaryPriceChangedError extends Error {
  readonly code='PRODUCT_PRICE_CHANGED'
  constructor(readonly productId:string,readonly variantId:string|null,readonly quantity:number,readonly expectedUnitPrice:number,readonly currentUnitPrice:number,readonly priceSource:string){
    super('The ordinary product price changed. Review the current goods price and delivery options before placing this order.')
    this.name='OrdinaryPriceChangedError'
  }
  response(){return {error:this.message,code:this.code,productId:this.productId,variantId:this.variantId,quantity:this.quantity,expectedUnitPrice:this.expectedUnitPrice,currentUnitPrice:this.currentUnitPrice,priceSource:this.priceSource}}
}
export function assertReviewedOrdinaryUnitPrice(productId:string,variantId:string|null,quantity:number,expectedUnitPrice:number|undefined,current:{unitPrice:number;priceSource:string}){
  if(expectedUnitPrice!==undefined&&expectedUnitPrice!==current.unitPrice)throw new OrdinaryPriceChangedError(productId,variantId,quantity,expectedUnitPrice,current.unitPrice,current.priceSource)
}
