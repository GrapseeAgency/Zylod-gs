import type { Prisma } from '@prisma/client'
import { broadcastToRoom } from '@/lib/realtime-broadcast'

type Decision = 'accepted' | 'declined' | 'not_selected'
type DecidedQuote = { id:string; revision:number; supplierId:string; supplier:{userId:string}; decision:Decision }

export function outcomeView(row:{relatedEntityId:string|null;relatedQuoteId:string|null;relatedQuoteRevision:number|null;relatedQuoteDecision:string|null}){
  const {relatedEntityId,relatedQuoteId,relatedQuoteRevision,relatedQuoteDecision}=row
  if(!relatedEntityId||!relatedQuoteId||relatedQuoteRevision===null||!Number.isInteger(relatedQuoteRevision)||relatedQuoteRevision<0||
    !['accepted','declined','not_selected'].includes(relatedQuoteDecision??''))return null
  return {rfqId:relatedEntityId,quoteId:relatedQuoteId,revision:relatedQuoteRevision,
    status:relatedQuoteDecision==='accepted'?'accepted':'rejected',reason:relatedQuoteDecision}
}

/** Transactional account inbox only; no emails, push, payments or inventory
 * writes. Caller passes exactly the quotes whose pending state just changed. */
export async function recordQuoteOutcomes(tx:Prisma.TransactionClient,rfqId:string,quotes:DecidedQuote[]){
  await tx.notifications.createMany({data:quotes.map(q=>({
    userId:q.supplier.userId,type:'system',relatedEntityId:rfqId,relatedQuoteId:q.id,relatedQuoteRevision:q.revision,relatedQuoteDecision:q.decision,
    title:q.decision==='accepted'?'Your RFQ quote was accepted':q.decision==='declined'?'Your RFQ quote was declined':'Your RFQ quote was not selected',
    body:q.decision==='accepted'?`The buyer accepted revision ${q.revision} of your quote. An award is not a placed or paid order.`:
      q.decision==='declined'?`The buyer declined revision ${q.revision} of your quote. Review it in your RFQ inbox.`:
      `This RFQ was awarded. Revision ${q.revision} of your quote was not selected.`,
  }))})
}

/** Best-effort online refresh after commit. Bound the number of simultaneous
 * deliveries; a missed signal never prevents reopening the durable inbox. */
export async function broadcastQuoteOutcomes(rfqId:string,rfqStatus:string,quotes:DecidedQuote[]){
  let next=0
  async function publish(){
    while(next<quotes.length){
      const q=quotes[next++]
      await broadcastToRoom('seller:'+q.supplierId,q.decision==='accepted'?'rfq:quote-accepted':'rfq:quote-rejected',
        {rfqId,quoteId:q.id,revision:q.revision,rfqStatus})
    }
  }
  await Promise.all(Array.from({length:Math.min(4,quotes.length)},publish))
}
