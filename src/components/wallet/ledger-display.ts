export type LedgerLang='bn'|'en'
export interface WalletEntry {
 id:string;type:string;amount:number;balanceAfter:number;description:string|null;currency:string|null;currencySource:string;createdAt:string;relatedEntityId:string|null;status:string
}
export interface WalletRecord extends WalletEntry {
 referenceNumber:string;fee:number|null;paymentMethod:string|null
 evidence?:{basis:string;maskedBeneficiary:string|null;settledAt:string|null}
}
export function ledgerMoney(value:number|null|undefined,currency:string|null,lang:LedgerLang,signed=false){
 if(typeof value!=='number'||!Number.isFinite(value) )return lang==='bn'?'নথিভুক্ত নেই':'Not recorded'
 const n=new Intl.NumberFormat(lang==='bn'?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(value))
 if(!currency){const raw=new Intl.NumberFormat(lang==='bn'?'bn-BD':'en-BD',{maximumFractionDigits:15}).format(Math.abs(value));return (value<0?'−':signed&&value>0?'+':'')+raw+' ('+(lang==='bn'?'মুদ্রা নথিভুক্ত নেই':'currency not recorded')+')'}
 const mark=currency==='BDT'?'৳':currency+' '
 return (value<0?'−':signed&&value>0?'+':'')+mark+n
}
const types:Record<string,[string,string]>={deposit:['জমা','Deposit'],refund:['ফেরত','Refund'],withdrawal:['উত্তোলন','Withdrawal'],payment:['পরিশোধ','Payment'],cashback:['ক্যাশব্যাক','Cashback'],payout:['বিক্রেতার প্রাপ্তি','Seller proceeds'],adjustment:['সমন্বয়','Adjustment'],credit:['ক্রেডিট','Credit']}
export function ledgerType(raw:string,lang:LedgerLang){return types[raw]?.[lang==='bn'?0:1]??raw}
export function ledgerTime(iso:string|null|undefined,lang:LedgerLang){
 const t=iso?new Date(iso):null
 return t && Number.isFinite(t.getTime())?new Intl.DateTimeFormat(lang==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(t):lang==='bn'?'নথিভুক্ত নেই':'Not recorded'
}
