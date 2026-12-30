import {normalizeWholesaleNumber} from './wholesale-search-query'
import {exactNegotiatedPriceToken} from './rfq-negotiated-price'
import {matchesRecordedDecimalDigits} from './ordinary-price-precondition'

/** Parse the seller's typed digits before serializing a JSON number. A stated
 * inquiry price can have finer precision; it is not a purchasable offer. */
export function supplierQuotePrice(text:string,orderable:boolean):number|null{
 const amount=normalizeWholesaleNumber(text)
 if(amount===undefined||amount<=0)return null
 const raw=text.trim().replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x09e6)).replace(/,/g,'')
 return (orderable?exactNegotiatedPriceToken(raw,amount):matchesRecordedDecimalDigits(raw,amount))?amount:null
}
