import type {Prisma,buyerRescheduleFilings} from '@prisma/client'
type Tx=Pick<Prisma.TransactionClient,'orders'|'buyerRescheduleFilings'>
export class PreferenceProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export type PreferenceTerms={requestedDate:string;window:string;instructions:string|null}
export const reschedulableStatuses=new Set(['pending','confirmed','packed','shipped'])
export function preferenceKey(k:string|null,required:boolean){if(k===null&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new PreferenceProblem(400,'INVALID_RESCHEDULE_KEY');return k}
export function originalPreference(r:buyerRescheduleFilings){
 return {id:r.requestId,requestId:r.requestId,orderId:r.orderId,orderNumber:r.orderNumber,requestedDate:r.requestedDate.toISOString(),requestedCalendarDate:r.requestedCalendarDate,submittedCalendarInput:r.requestedCalendarDate,calendarDateEvidence:'recorded',
 window:r.window,instructions:r.instructions,status:'pending',confirmationStatus:'not_confirmed',createdAt:r.filedAt.toISOString(),noticeCount:r.noticeCount,
 source:'original_buyer_date_preference',appointmentBooked:false,carrierConfirmed:false,feeQuote:null}
}
export async function priorPreference(tx:Tx,buyer:string,order:string,key:string,terms?:PreferenceTerms){
 const o=await tx.orders.findFirst({where:{id:order,buyerId:buyer},select:{id:true}});if(!o)throw new PreferenceProblem(404,'ORDER_NOT_FOUND')
 const r=await tx.buyerRescheduleFilings.findUnique({where:{buyerId_requestKey:{buyerId:buyer,requestKey:key}}})
 if(!r)return null
 if(r.orderId!==order){if(!terms)return null;throw new PreferenceProblem(409,'RESCHEDULE_INTENT_CHANGED')}
 if(terms&&(r.requestedCalendarDate!==terms.requestedDate||r.window!==terms.window||r.instructions!==terms.instructions))throw new PreferenceProblem(409,'RESCHEDULE_INTENT_CHANGED')
 return originalPreference(r)
}
