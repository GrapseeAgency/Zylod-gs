/** Financial statements and payout entries use their recorded denomination.
 * A catalog display currency does not convert or re-label wallet postings. */
export function walletAmount(value:number|null|undefined,currency:string|null|undefined,language:'en'|'bn'='en'){
 if(typeof value!=='number'||!Number.isFinite(value)||!currency)return '—'
 const n=new Intl.NumberFormat(language==='bn'?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)
 return currency==='BDT'?'৳'+n:currency+' '+n
}
