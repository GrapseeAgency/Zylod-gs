import { z } from 'zod'
import type { Prisma, rfqQuoteRevisionRequests } from '@prisma/client'
import { isBasketMode, parseBasketOffer } from './rfq-basket'
import { RfqContractError } from './rfq-write'

const amount=z.number().positive().refine(n=>Number.isSafeInteger(Math.round(n*100))&&Math.round(n*100)/100===n,'Enter a positive amount in BDT with at most two decimal places')
const targetInput=z.object({requestItemId:z.string().min(1),targetPricePerUnit:amount}).strict()
const note=z.string().trim().min(1).max(2000)
export const revisionProposal=z.object({expectedRevision:z.number().int().positive(),note:note.optional(),targets:z.array(targetInput).max(50).optional()}).strict()
  .refine(i=>!!i.note||!!i.targets?.length,'Add a note or at least one target unit price')
export const revisionDecline=z.object({action:z.literal('decline'),expectedRevision:z.number().int().positive(),note:note.optional()}).strict()
const savedTarget=targetInput.extend({productId:z.string(),variantId:z.string().nullable(),productName:z.string(),variantName:z.string().nullable(),variantValue:z.string().nullable(),
  unit:z.string(),baseUnit:z.string(),bundleSize:z.number().nullable(),quantity:z.number().positive(),quotedPricePerUnit:amount})
export const latestRevisionRequest={orderBy:{quoteRevision:'desc' as const},take:1}
export function revisionRequestView(r:rfqQuoteRevisionRequests|undefined){
  if(!r)return null
  const {targetsSnapshot,buyerNote,...rest}=r
  try{
    const parsed=z.array(savedTarget).safeParse(JSON.parse(targetsSnapshot))
    if(parsed.success)return {...rest,note:buyerNote,targets:parsed.data}
  }catch{}
  return {...rest,note:buyerNote,targets:null,termsUnavailable:true}
}
export async function buyerRevision(tx:Prisma.TransactionClient,id:string,quoteId:string,buyerId:string,input:z.infer<typeof revisionProposal>){
  const claimed=await tx.rfqRequests.updateMany({where:{id,buyerId,status:{in:['open','quoted']}},data:{updatedAt:new Date()}})
  const rfq=await tx.rfqRequests.findFirst({where:{id,buyerId},select:{requestMode:true,deadline:true}})
  if(!rfq)throw new RfqContractError('RFQ request not found',404)
  if(!claimed.count||!isBasketMode(rfq.requestMode)||rfq.deadline&&rfq.deadline.getTime()<Date.now())throw new RfqContractError('Request a revision only on a live, quoted basket before the quoting deadline.')
  const q=await tx.rfqQuotes.findFirst({where:{id:quoteId,rfqId:id},include:{supplier:{select:{userId:true}}}})
  if(!q)throw new RfqContractError('Quote not found',404)
  const sheet=parseBasketOffer(q.offerSnapshot,q.offerMode)
  if(q.status!=='pending'||q.revision!==input.expectedRevision||!sheet)throw new RfqContractError('Review the current pending whole-basket quote revision first.')
  const seen=new Set<string>()
  const targets=(input.targets??[]).map(t=>{
    const line=sheet.find(l=>l.requestItemId===t.requestItemId)
    if(!line||seen.has(t.requestItemId))throw new RfqContractError('Each price target must refer to a different item on this exact quote.',400)
    seen.add(t.requestItemId)
    return {...t,productId:line.productId,variantId:line.variantId,productName:line.productName,variantName:line.variantName,variantValue:line.variantValue,
      unit:line.unit,baseUnit:line.baseUnit,bundleSize:line.bundleSize,quantity:line.quantity,quotedPricePerUnit:line.pricePerUnit}
  }).sort((a,b)=>a.requestItemId.localeCompare(b.requestItemId))
  const targetsSnapshot=JSON.stringify(targets),buyerNote=input.note??null
  const prior=await tx.rfqQuoteRevisionRequests.findUnique({where:{quoteId_quoteRevision:{quoteId,quoteRevision:q.revision}}})
  if(prior){
    if(prior.status==='pending'&&prior.targetsSnapshot===targetsSnapshot&&prior.buyerNote===buyerNote)return {record:prior,status:200}
    throw new RfqContractError('A revision request already exists for this quote revision. Refresh to review its status.')
  }
  const record=await tx.rfqQuoteRevisionRequests.create({data:{quoteId,quoteRevision:q.revision,buyerNote,targetsSnapshot}})
  await tx.notifications.create({data:{userId:q.supplier.userId,type:'system',relatedEntityId:id,relatedQuoteId:q.id,relatedQuoteRevision:q.revision,relatedRfqRevisionRequestId:record.id,relatedRfqRevisionEvent:'requested',title:'Buyer requested a quote revision',body:'Open the request in your RFQ inbox to review your pending quote.'}})
  await tx.auditLogs.create({data:{actorId:buyerId,action:'rfq_revision_requested',entityType:'rfqQuotes',entityId:quoteId,metadata:JSON.stringify({rfqId:id,quoteId,quoteRevision:q.revision,revisionRequestId:record.id})}})
  return {record,status:201}
}
export async function sellerDeclineRevision(tx:Prisma.TransactionClient,id:string,quoteId:string,supplierId:string,actorId:string,input:z.infer<typeof revisionDecline>){
  const claimed=await tx.rfqRequests.updateMany({where:{id,status:{in:['open','quoted']},quotes:{some:{id:quoteId,supplierId}}},data:{updatedAt:new Date()}})
  const q=await tx.rfqQuotes.findFirst({where:{id:quoteId,rfqId:id,supplierId},include:{rfqRequest:{select:{buyerId:true}}}})
  if(!q)throw new RfqContractError('Quote not found',404)
  if(!claimed.count||q.status!=='pending'||q.revision!==input.expectedRevision)throw new RfqContractError('This quote is no longer open at the revision you reviewed.')
  const where={quoteId_quoteRevision:{quoteId,quoteRevision:q.revision}}
  const prior=await tx.rfqQuoteRevisionRequests.findUnique({where})
  if(!prior)throw new RfqContractError('Revision request not found',404)
  if(prior.status==='declined'&&prior.responseNote===(input.note??null))return prior
  if(prior.status!=='pending')throw new RfqContractError('This revision request has already been resolved.')
  const record=await tx.rfqQuoteRevisionRequests.update({where,data:{status:'declined',resolvedAt:new Date(),responseNote:input.note??null}})
  await tx.notifications.create({data:{userId:q.rfqRequest.buyerId,type:'system',relatedEntityId:id,relatedQuoteId:q.id,relatedQuoteRevision:q.revision,relatedRfqRevisionRequestId:record.id,relatedRfqRevisionEvent:'declined',title:'Supplier declined your revision request',body:'Your original quote remains unchanged. Review it in your RFQs.'}})
  await tx.auditLogs.create({data:{actorId,action:'rfq_revision_declined',entityType:'rfqQuotes',entityId:quoteId,metadata:JSON.stringify({rfqId:id,quoteId,quoteRevision:q.revision,revisionRequestId:record.id})}})
  return record
}
