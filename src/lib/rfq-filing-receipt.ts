import {NextResponse} from 'next/server'
import {db} from './db'
import {basketItemView, isBasketMode} from './rfq-basket'

export interface RfqFilingIntent {buyerId:string; key:string; fingerprint:string}
export const validRfqFilingKey=(value:string)=>/^[A-Za-z0-9_-]{16,100}$/.test(value)

export {commercialRequestFingerprint as rfqFilingFingerprint} from './commercial-request-identity'
export const newRfqFilingRecord=(f:RfqFilingIntent|null)=>f?{filing:{create:{buyerId:f.buyerId,requestKey:f.key,fingerprint:f.fingerprint}}}:{}
export const rfqFilingProof=(row:{id:string;createdAt:Date})=>({id:row.id,status:'open' as const,createdAt:row.createdAt.toISOString()})
export async function previousRfqFiling(f:RfqFilingIntent){
  const saved=await db.rfqFilingReceipts.findUnique({where:{buyerId_requestKey:{buyerId:f.buyerId,requestKey:f.key}},include:{rfq:{include:{items:true}}}})
  if(!saved)return null
  if(saved.fingerprint!==f.fingerprint)return NextResponse.json({error:'This retry key already records a different sourcing request. Use a new key for a deliberately new request.',code:'rfq_filing_changed'},{status:409})
  const row=saved.rfq
  if(!row||row.buyerId!==f.buyerId)return NextResponse.json({error:'The earlier filing is recorded, but the request is no longer available.',code:'rfq_filing_unavailable'},{status:409})
  return NextResponse.json({success:true,data:isBasketMode(row.requestMode)?{...row,items:row.items.map(basketItemView)}:row,filingReceipt:rfqFilingProof(row),replayed:true})
}
