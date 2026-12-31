import {Prisma,type orderServiceFeedback} from '@prisma/client'
import {z} from 'zod'
const id=z.string().min(1).max(160)
const stars=z.number().int().min(1).max(5)
export const serviceFeedbackInput=z.object({subOrderId:id,deliveryRating:stars,supplierRating:stars,productQualityRating:stars.nullable().optional(),comment:z.string().trim().max(1200).optional()}).strict()
export type Input=z.infer<typeof serviceFeedbackInput>
const keyRx=/^[A-Za-z0-9_-]{16,100}$/
export class ServiceFeedbackProblem extends Error{
 constructor(readonly status:number,readonly code:string){super(code)}
}
export function intentKey(v:string|null,required:boolean){
 if(v===null&&!required)return null
 if(!v||!keyRx.test(v))throw new ServiceFeedbackProblem(400,'INVALID_FILING_KEY')
 return v
}
type Tx=Pick<Prisma.TransactionClient,'subOrders'|'orderServiceFeedback'|'auditLogs'>
function view(f:orderServiceFeedback){return {receipt:{id:f.id,orderId:f.orderId,subOrderId:f.subOrderId,supplierId:f.supplierId,
  deliveryRating:f.deliveryRating,supplierRating:f.supplierRating,productQualityRating:f.productQualityRating,comment:f.comment,
  submittedAt:f.submittedAt.toISOString(),visibility:'private' as const,publicProductReview:false as const},
  moderation:{status:f.moderationStatus,updatedAt:f.moderatedAt?.toISOString()??null}}}
async function scope(tx:Tx,buyerId:string,orderId:string,subOrderId:string){
 const s=await tx.subOrders.findFirst({where:{id:subOrderId,orderId,order:{buyerId}},select:{id:true,orderId:true,supplierId:true,status:true}})
 if(!s)throw new ServiceFeedbackProblem(404,'SHIPMENT_NOT_FOUND')
 return s
}
type Scope=Awaited<ReturnType<typeof scope>>
function display(s:Scope,f:orderServiceFeedback|null){
 return {orderId:s.orderId,subOrderId:s.id,supplierId:s.supplierId,shipmentStatus:s.status,
  eligibility:{canFile:!f&&s.status==='delivered',reason:f?'already_filed':s.status==='delivered'?'eligible':'shipment_not_delivered'},
  ...(f?view(f):{receipt:null,moderation:null})}
}
export async function readServiceFeedback(tx:Tx,buyerId:string,orderId:string,subOrderId:string,key:string|null){
 if(!id.safeParse(subOrderId).success)throw new ServiceFeedbackProblem(400,'SHIPMENT_REQUIRED')
 const s=await scope(tx,buyerId,orderId,subOrderId)
 const f=await tx.orderServiceFeedback.findFirst({where:{orderId,buyerId,subOrderId,...(key?{requestKey:key}:{})}})
 if(key&&!f)throw new ServiceFeedbackProblem(404,'SERVICE_FEEDBACK_FILING_NOT_FOUND')
 return display(s,f)
}
export async function fileServiceFeedback(tx:Tx,buyerId:string,orderId:string,key:string,v:Input){
 const s=await scope(tx,buyerId,orderId,v.subOrderId)
 const prior=await tx.orderServiceFeedback.findUnique({where:{buyerId_requestKey:{buyerId,requestKey:key}}})
 if(prior){
   if(prior.orderId!==orderId||prior.subOrderId!==v.subOrderId||prior.supplierId!==s.supplierId||prior.deliveryRating!==v.deliveryRating||prior.supplierRating!==v.supplierRating||
     prior.productQualityRating!==(v.productQualityRating??null)||prior.comment!==(v.comment??''))throw new ServiceFeedbackProblem(409,'SERVICE_FEEDBACK_INTENT_CHANGED')
   return {created:false,data:display(s,prior)}
 }
 if(await tx.orderServiceFeedback.findUnique({where:{subOrderId:s.id},select:{id:true}}))throw new ServiceFeedbackProblem(409,'SHIPMENT_FEEDBACK_ALREADY_FILED')
 if(s.status!=='delivered')throw new ServiceFeedbackProblem(409,'SHIPMENT_NOT_DELIVERED')
 const f=await tx.orderServiceFeedback.create({data:{orderId,subOrderId:s.id,buyerId,supplierId:s.supplierId,requestKey:key,
   deliveryRating:v.deliveryRating,supplierRating:v.supplierRating,productQualityRating:v.productQualityRating??null,comment:v.comment??''}})
 // Audit the filing, not the private comment, rating, token or public review.
 await tx.auditLogs.create({data:{actorId:buyerId,action:'order_service_feedback_filed',entityType:'orderServiceFeedback',entityId:f.id,metadata:JSON.stringify({orderId,subOrderId:s.id})}})
 return {created:true,data:display(s,f)}
}
