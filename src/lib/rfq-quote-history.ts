import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { offerSchema, parseRfqOffer } from '@/lib/rfq-offer'
import { parseBasketOffer } from '@/lib/rfq-basket'

const lineSchema = offerSchema.extend({ requestItemId: z.string().min(1) }).strict()
const termsSchema = z.object({
  id: z.string(), rfqId: z.string(), supplierId: z.string(), revision: z.number().int().nonnegative(),
  offerMode: z.enum(['sku', 'basket', 'inquiry']).nullable(),
  pricePerUnit: z.number().positive().nullable(), totalPrice: z.number().positive(),
  deliveryDays: z.number().int().nonnegative().nullable(), message: z.string().nullable(),
  offer: offerSchema.nullable(), lines: z.array(lineSchema).min(2).max(50).nullable(),
})
type Terms = z.infer<typeof termsSchema>
type Identity = { id:string; rfqId:string; supplierId:string }
type Event = { metadata:string; createdAt:Date }
type HistoryEntry = { revision:number; evidence:'submission'|'preceding_snapshot'|'not_recorded'|'inconsistent'; submittedAt:Date|null; capturedAt:Date|null; terms:Terms|null }
type Evidence = { terms:Terms; submittedAt:Date|null; capturedAt:Date; source:'submission'|'preceding_snapshot' }

function validTerms(raw:unknown, ids:Identity):Terms|null {
  const read=termsSchema.safeParse(raw)
  if(!read.success)return null
  const t=read.data
  if(t.id!==ids.id||t.rfqId!==ids.rfqId||t.supplierId!==ids.supplierId)return null
  if(t.offerMode==='basket'){
    if(!t.lines||t.offer||t.pricePerUnit!==null||t.lines.some(l=>l.supplierId!==ids.supplierId))return null
    if(new Set(t.lines.map(l=>l.requestItemId)).size!==t.lines.length||
      new Set(t.lines.map(l=>JSON.stringify([l.productId,l.variantId]))).size!==t.lines.length)return null
    if(t.lines.reduce((sum,l)=>sum+Math.round(l.totalPrice*100),0)/100!==t.totalPrice)return null
  }else if(t.offerMode==='sku'){
    if(!t.offer||t.lines||t.offer.supplierId!==ids.supplierId||t.offer.pricePerUnit!==t.pricePerUnit||t.offer.totalPrice!==t.totalPrice)return null
  }else if(t.lines||t.offer||t.pricePerUnit===null)return null // legacy/inquiry is not an inferred listing
  return t
}
function sameTerms(a:Terms,b:Terms){
  // A sheet is identified by its requested lines, not their returned array order.
  const key=(t:Terms)=>JSON.stringify({...t,lines:t.lines?[...t.lines].sort((x,y)=>x.requestItemId.localeCompare(y.requestItemId)):null})
  return key(a)===key(b)
}

/** No live products/prices, inferred timestamps or reconstructed missing bids.
 * The current row establishes identity/state, never a substitute for missing
 * historic evidence. Only this supplier's submitted RFQ events are selected. */
export async function quoteRevisionHistory(db:PrismaClient,rfqId:string,quoteId:string,userId:string,before:number|null){
  return db.$transaction(async tx=>{
    const q=await tx.rfqQuotes.findFirst({where:{id:quoteId,rfqId,OR:[{rfqRequest:{buyerId:userId}},{supplier:{userId}}]},
      select:{id:true,rfqId:true,supplierId:true,revision:true,status:true,offerMode:true,offerSnapshot:true,pricePerUnit:true,totalPrice:true,
        deliveryDays:true,message:true,supplier:{select:{userId:true}}}})
    if(!q)return null
    const currentRevision=q.revision
    const head=Math.min(currentRevision,before===null?q.revision:before-1),low=Math.max(0,head-19)
    // Select only events in this 20-revision window, including the next
    // revision's persisted BEFORE image and an initial event to establish
    // whether this particular quote started at zero (legacy) or one.
    // Invalid legacy JSON cannot abort a valid quote's history.
    const rows=await tx.$queryRaw<Event[]>(Prisma.sql`
      WITH submitted AS (
        SELECT createdAt, CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END AS meta
        FROM auditLogs WHERE action='rfq_quoted' AND entityType='rfqRequests' AND entityId=${rfqId} AND actorId=${q.supplier.userId}
      )
      SELECT createdAt,meta AS metadata FROM submitted
      WHERE json_extract(meta,'$.quoteId')=${q.id} AND json_extract(meta,'$.rfqId')=${rfqId}
        AND json_extract(meta,'$.supplierId')=${q.supplierId} AND json_extract(meta,'$.actorType')='supplier'
        AND (json_extract(meta,'$.after.revision') BETWEEN ${low} AND ${head+1}
          OR (json_type(meta,'$.before')='null' AND json_extract(meta,'$.after.revision') IN (0,1)))
      ORDER BY createdAt ASC LIMIT 65`)
    const evidence=new Map<number,Evidence>(),conflicts=new Set<number>(),origins=new Set<number>()
    function record(terms:Terms,at:Date,source:Evidence['source']){
      if(terms.revision>currentRevision)return
      const prior=evidence.get(terms.revision)
      if(prior&&(!sameTerms(prior.terms,terms)||(prior.source==='submission'&&source==='submission'))){conflicts.add(terms.revision);return}
      if(!prior||source==='submission')evidence.set(terms.revision,{terms,capturedAt:at,submittedAt:source==='submission'?at:null,source})
    }
    for(const row of rows){
      const meta=JSON.parse(row.metadata)
      const after=validTerms(meta.after,q),prior=validTerms(meta.before,q)
      if(!after||!(row.createdAt instanceof Date)||!Number.isFinite(row.createdAt.getTime()))continue
      if(meta.before===null){
        if(after.revision!==0&&after.revision!==1)continue
        origins.add(after.revision)
      }else{
        if(!prior||prior.revision+1!==after.revision)continue
        record(prior,row.createdAt,'preceding_snapshot')
      }
      record(after,row.createdAt,'submission')
    }
    const stored=validTerms({...q,offer:parseRfqOffer(q.offerSnapshot),lines:parseBasketOffer(q.offerSnapshot,q.offerMode)},q)
    const last=evidence.get(q.revision)
    if(last&&(!stored||!sameTerms(last.terms,stored)))conflicts.add(q.revision)
    const ambiguousWindow=rows.length>=65||origins.size>1
    const originRevision=!ambiguousWindow&&origins.size===1?[...origins][0]:null
    const first=Math.max(low,originRevision??0)
    const history:HistoryEntry[]=[]
    for(let revision=head;revision>=first;revision--){
      const seen=evidence.get(revision)
      // With no origin, do not invent a 'missing revision 0' for an explicit
      // sheet; a known legacy revision 0 is still represented faithfully.
      if(revision===0&&!seen&&originRevision===null&&q.revision!==0)continue
      const invalid=ambiguousWindow||conflicts.has(revision)
      history.push({revision,evidence:invalid?'inconsistent':seen?.source??'not_recorded',
        submittedAt:invalid?null:seen?.submittedAt??null,capturedAt:invalid?null:seen?.capturedAt??null,terms:invalid?null:seen?.terms??null})
    }
    return {rfqId,quoteId:q.id,supplierId:q.supplierId,currentRevision:q.revision,currentStatus:q.status,
      originRevision,history,nextBeforeRevision:low>Math.max(0,originRevision??0)?low:null}
  },{maxWait:5000,timeout:10000})
}
