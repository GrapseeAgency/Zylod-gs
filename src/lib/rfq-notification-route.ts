/** The actual participant-scoped quote decision supplied by the notification API. */
export type RfqOutcome={rfqId:string;quoteId:string;revision:number;status:'accepted'|'rejected';reason:'accepted'|'declined'|'not_selected'}
export function readRfqOutcome(value:unknown):RfqOutcome|null{
 if(!value||typeof value!=='object')return null
 const v=value as Partial<RfqOutcome>
 if(typeof v.rfqId!=='string'||!v.rfqId||typeof v.quoteId!=='string'||!v.quoteId||typeof v.revision!=='number'||!Number.isSafeInteger(v.revision)||v.revision<0)return null
 if(!(v.status==='accepted'&&v.reason==='accepted'||v.status==='rejected'&&(v.reason==='declined'||v.reason==='not_selected')))return null
 return {rfqId:v.rfqId,quoteId:v.quoteId,revision:v.revision,status:v.status,reason:v.reason}
}
export function rfqOutcomeLink(value:unknown,userType?:string|null){const v=readRfqOutcome(value);return v&&userType==='supplier'?{page:'customer-rfq-inbox',params:{rfqId:v.rfqId,quoteId:v.quoteId,quoteRevision:String(v.revision)}}:null}
