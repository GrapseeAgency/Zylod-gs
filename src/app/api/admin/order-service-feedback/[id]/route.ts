import {NextRequest,NextResponse} from 'next/server'
import {z} from 'zod'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {checkoutTransaction} from '@/lib/checkout-write'
const body=z.object({expectedStatus:z.literal('pending'),decision:z.enum(['reviewed','dismissed'])}).strict()
export async function PATCH(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 const res=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
 const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return res({error:'Sign in required'},401)
 if(a.user.userType!=='admin')return res({error:'Moderator access required'},403)
 const rl=checkRateLimit(req,'admin-private-service-feedback-decision',30,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const input=body.safeParse(await req.json().catch(()=>null));if(!input.success)return res({error:'Review the pending original and supply an explicit decision.'},422)
 const {id}=await params,actor=a.user.id
 try{
  const result=await checkoutTransaction(true,async tx=>{
   const row=await tx.orderServiceFeedback.findUnique({where:{id},select:{id:true,moderationStatus:true,moderatedAt:true}})
   if(!row)return {status:404}
   if(row.moderationStatus!=='pending')return {status:row.moderationStatus===input.data.decision?200:409,data:row}
   const time=new Date()
   const changed=await tx.orderServiceFeedback.updateMany({where:{id,moderationStatus:'pending'},data:{moderationStatus:input.data.decision,moderatedAt:time,moderatedBy:actor}})
   if(changed.count!==1)return {status:409}
   await tx.auditLogs.create({data:{actorId:actor,action:'order_service_feedback_moderated',entityType:'orderServiceFeedback',entityId:id,metadata:JSON.stringify({decision:input.data.decision})}})
   return {status:200,data:{id,moderationStatus:input.data.decision,moderatedAt:time}}
  })
  return result.status===200?res({success:true,data:result.data}):res({error:result.status===404?'Feedback not found':'Decision already changed'},result.status)
 }catch{return res({error:'Moderation could not be confirmed. Reload the queue before taking action.'},503)}
}
