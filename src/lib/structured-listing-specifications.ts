import type {Prisma} from '@prisma/client'
import type {ProductPayload} from './product-contract'
import {ListingReviewIssue} from './listing-review-issue'
type Existing={id:string;specName:string;specValue:string;sortOrder:number}
export const orderedSpecs={orderBy:[{sortOrder:'asc' as const},{id:'asc' as const}]} satisfies Prisma.products$specificationsArgs
export function specPlan(current:Existing[],incoming:ProductPayload['specifications']){
 if(incoming===undefined)return {mode:'preserve' as const,changes:[],removedIds:[] as string[]}
 const ids=new Set<string>(),names=new Set<string>()
 const changes=incoming.map((s,sortOrder)=>{
  const normalized=s.specName.normalize('NFKC').trim().toLowerCase()
  if(names.has(normalized))throw new ListingReviewIssue(422,'DUPLICATE_SPECIFICATION_NAME')
  names.add(normalized)
  const prior=s.id?current.find(v=>v.id===s.id):null
  if(s.id&&(!prior||ids.has(s.id)))throw new ListingReviewIssue(422,'SPECIFICATION_ID_NOT_ON_LISTING')
  if(s.id)ids.add(s.id)
  if(!s.id&&current.some(v=>v.specName.normalize('NFKC').trim().toLowerCase()===normalized))throw new ListingReviewIssue(409,'RETAIN_SPECIFICATION_ID')
  return {existingId:prior?.id??null,prior:prior?{specName:prior.specName,specValue:prior.specValue,sortOrder:prior.sortOrder}:null,proposed:{specName:s.specName,specValue:s.specValue,sortOrder}}
 })
 return {mode:'replace_reviewed' as const,changes,removedIds:current.filter(v=>!ids.has(v.id)).map(v=>v.id).sort()}
}
export async function applySpecs(tx:Prisma.TransactionClient,productId:string,plan:ReturnType<typeof specPlan>){
 if(plan.mode==='preserve')return
 if(plan.removedIds.length){const d=await tx.productSpecifications.deleteMany({where:{productId,id:{in:plan.removedIds}}});if(d.count!==plan.removedIds.length)throw new ListingReviewIssue(409,'LISTING_SPECIFICATIONS_CHANGED')}
 for(const v of plan.changes){
  if(v.existingId){const d=await tx.productSpecifications.updateMany({where:{productId,id:v.existingId},data:v.proposed});if(d.count!==1)throw new ListingReviewIssue(409,'LISTING_SPECIFICATIONS_CHANGED')}
  else await tx.productSpecifications.create({data:{productId,...v.proposed}})
 }
}
