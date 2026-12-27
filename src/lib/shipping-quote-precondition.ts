import { exactNonNegativePurchaseQuantity } from './purchase-quantity'
import type { QuoteOption } from './shipping'

/** A reviewed price is a precondition, never an input to the payable amount.
 * Existing clients may omit it; explicit zero is a real waived fee. */
export function isExactExpectedShippingPrice(value:unknown):value is number {
  return typeof value==='number'&&exactNonNegativePurchaseQuantity(value)===value
}
export function matchesExpectedShippingDigits(original:unknown,value:number):boolean{
  return exactNonNegativePurchaseQuantity(original)===value
}

export class ShippingQuoteChangedError extends Error {
  readonly code='SHIPPING_QUOTE_CHANGED'
  constructor(readonly supplierId:string,readonly methodId:string,readonly expectedPrice:number,readonly currentQuote:QuoteOption|null){
    super(currentQuote?'Shipping quote changed. Review and explicitly select the current quote before placing this order.':'The selected shipping method is no longer available. Review your current delivery options.')
    this.name='ShippingQuoteChangedError'
  }
  response(){return {error:this.message,code:this.code,supplierId:this.supplierId,methodId:this.methodId,expectedPrice:this.expectedPrice,currentQuote:this.currentQuote}}
}

/** Invoked in the atomic authoritative checkout transaction, before order,
 * stock and payment writes. Caller still uses the selected server quote. */
export function assertExpectedShippingQuote(supplierId:string,methodId:string,expectedPrice:number|undefined,current:QuoteOption|undefined){
  if(expectedPrice!==undefined&&(!current||current.price!==expectedPrice))throw new ShippingQuoteChangedError(supplierId,methodId,expectedPrice,current??null)
}

/** Validate the authoritative current method projection before putting it
 * in a browser choice. A response is not a selection; the user must choose. */
export function isCurrentShippingQuote(value:unknown,methodId:string):value is QuoteOption {
  if(!value||typeof value!=='object')return false
  const row=value as QuoteOption
  return row.methodId===methodId&&typeof row.methodName==='string'&&
    isExactExpectedShippingPrice(row.price)&&isExactExpectedShippingPrice(row.basePrice)&&
    (row.freeAbove===null||isExactExpectedShippingPrice(row.freeAbove))&&
    typeof row.freeShipping==='boolean'&&(row.estimatedDays===null||typeof row.estimatedDays==='string')
}
