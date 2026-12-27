import { Prisma } from '@prisma/client'
import { db } from './db'

const events=['requested','declined','revised'] as const
type Event=(typeof events)[number]
type Notice={id:string;type:string;relatedEntityId:string|null;relatedShipmentId:string|null;relatedPaymentId:string|null;
  relatedQuoteId:string|null;relatedQuoteRevision:number|null;relatedQuoteDecision:string|null;
  relatedServiceKind:string|null;relatedServiceOrderId:string|null;relatedRfqRevisionRequestId:string|null;relatedRfqRevisionEvent:string|null;relatedComplaintTargetKind?:string|null;relatedComplaintOrderId?:string|null}
export type RfqRevisionNoticeTarget={rfqId:string;quoteId:string;revision:number;revisionRequestId:string;event:Event;evidence:'recorded'} |
  {rfqId:string;evidence:'legacy_exact_request'}
const candidate=(row:Notice)=>row.type==='system'&&!!row.relatedEntityId&&!row.relatedShipmentId&&!row.relatedPaymentId&&
  row.relatedServiceKind===null&&row.relatedServiceOrderId===null&&row.relatedQuoteDecision===null&&!row.relatedComplaintTargetKind&&!row.relatedComplaintOrderId

/** Existing notices already carry their exact RFQ id; newly typed notices
 * also record the actual private request and involved supplier quote/revision.
 * This is only navigation evidence, never the target amount or private note. */
export function recordedRfqRevisionTarget(row:Notice):RfqRevisionNoticeTarget|null{
  if(!candidate(row)||!row.relatedEntityId||!row.relatedQuoteId||row.relatedQuoteRevision===null||
     !Number.isSafeInteger(row.relatedQuoteRevision)||row.relatedQuoteRevision<=0||
     !row.relatedRfqRevisionRequestId||!events.includes(row.relatedRfqRevisionEvent as Event))return null
  return {rfqId:row.relatedEntityId,quoteId:row.relatedQuoteId,revision:row.relatedQuoteRevision,
    revisionRequestId:row.relatedRfqRevisionRequestId,event:row.relatedRfqRevisionEvent as Event,evidence:'recorded'}
}

/** Legacy only supported by a real existing participant RFQ reference and an
 * actual associated private revision request. Never guess a historical
 * event, participating quote or revision from legacy notice wording. */
export async function resolveRfqRevisionNoticeTargets(rows:Notice[],recipientId:string){
  const targets=new Map<string,RfqRevisionNoticeTarget>()
  const legacy:Notice[]=[]
  for(const row of rows){
    const actual=recordedRfqRevisionTarget(row)
    if(actual){targets.set(row.id,actual);continue}
    if(candidate(row)&&row.relatedQuoteId===null&&row.relatedQuoteRevision===null&&
      row.relatedRfqRevisionRequestId===null&&row.relatedRfqRevisionEvent===null)legacy.push(row)
  }
  const ids=[...new Set(legacy.flatMap(row=>row.relatedEntityId?[row.relatedEntityId]:[]))]
  if(!ids.length)return targets
  const related=await db.rfqRequests.findMany({
    where:{id:{in:ids},OR:[
      {buyerId:recipientId,quotes:{some:{revisionRequests:{some:{}}}}},
      {quotes:{some:{supplier:{userId:recipientId},revisionRequests:{some:{}}}}},
    ]},select:{id:true},
  })
  const matched=related.map(row=>row.id)
  if(!matched.length)return targets
  // Generic system notices have several existing target rails. Only exact
  // id existence is used to rule out an ambiguous different real entity.
  const elsewhere=await db.$queryRaw<Array<{id:string}>>(Prisma.sql`
    SELECT id FROM supportTickets WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM sellerSupportTickets WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM sellerCustomerQueries WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM complaints WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM reportedUsers WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM sellerVerificationDocuments WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM orders WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM returnRequests WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM sampleOrders WHERE id IN (${Prisma.join(matched)})
    UNION SELECT id FROM inspectionRequests WHERE id IN (${Prisma.join(matched)})
  `)
  const ambiguous=new Set(elsewhere.map(row=>row.id)),actualIds=new Set(matched)
  for(const row of legacy){
    const id=row.relatedEntityId
    if(id&&actualIds.has(id)&&!ambiguous.has(id))targets.set(row.id,{rfqId:id,evidence:'legacy_exact_request'})
  }
  return targets
}
