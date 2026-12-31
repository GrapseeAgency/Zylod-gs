/** Only immutable stamps on this entry qualify. A wallet's present
 * denomination, note or a guessed payment method cannot establish the past. */
export function postingDenomination(r:{type:string;postingCurrency:string|null;orderDebitCurrency:string|null}){
 const p=r.postingCurrency,legacy=r.type==='payment'?r.orderDebitCurrency:null
 if(p!==null&&legacy!==null&&p!==legacy)return {currency:null,currencySource:'conflicting' as const}
 const c=p??legacy
 if(typeof c!=='string'||!(/^[A-Z]{3}$/).test(c))return {currency:null,currencySource:'not_recorded' as const}
 return {currency:c,currencySource:p!==null?'posting' as const:'order_debit' as const}
}
