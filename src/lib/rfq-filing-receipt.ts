import {createHash} from 'node:crypto'
import {NextResponse} from 'next/server'
import {db} from './db'
import {basketItemView, isBasketMode} from './rfq-basket'
import {decimalIdentity} from './ordinary-price-precondition'

export interface RfqFilingIntent {buyerId:string; key:string; fingerprint:string}
export const validRfqFilingKey=(value:string)=>/^[A-Za-z0-9_-]{16,100}$/.test(value)

/** Preserve the original digits (including changes a Float would discard),
 * JSON types, array order and string contents; object order and equivalent
 * numeric spellings do not turn a genuine retry into a new sourcing need. */
export function rfqFilingFingerprint(text:string,body:unknown){
  const source=JSON.parse(text.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,x=>x.startsWith('"')?x:JSON.stringify(x)))
  const canonical=(v:unknown,raw:unknown):unknown=>{
    if(typeof v==='number')return ['n',decimalIdentity(raw)??String(raw)]
    if(Array.isArray(v))return ['a',v.map((e,i)=>canonical(e,(raw as unknown[])[i]))]
    if(v&&typeof v==='object')return ['o',Object.keys(v).sort().map(k=>[k,canonical((v as Record<string,unknown>)[k],(raw as Record<string,unknown>)[k])])]
    return ['v',v]
  }
  return createHash('sha256').update(JSON.stringify(canonical(body,source))).digest('hex')
}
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
