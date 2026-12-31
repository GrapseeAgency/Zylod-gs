import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {fileServiceFeedback,intentKey,readServiceFeedback,serviceFeedbackInput,ServiceFeedbackProblem} from '@/lib/order-service-feedback'
type Context={params:Promise<{id:string}>}
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
async function buyer(req:NextRequest){
 const a=await authenticateRequest(req);if(!a.authenticated||!a.user)throw new ServiceFeedbackProblem(401,'SIGN_IN_REQUIRED')
 if(a.user.userType!=='buyer')throw new ServiceFeedbackProblem(403,'BUYER_ACCOUNT_REQUIRED')
 return a.user.id
}
function error(e:unknown){
 if(e instanceof ServiceFeedbackProblem)return reply({error:e.message,code:e.code},e.status)
 return reply({error:'Unable to confirm this filing. Read the original using the same key before taking action.',code:'SERVICE_FEEDBACK_UNAVAILABLE'},503)
}
export async function GET(request:NextRequest,{params}:Context){
 try{
  const who=await buyer(request),{id}=await params,key=intentKey(request.headers.get('Idempotency-Key'),false)
  const rl=checkRateLimit(request,'service-feedback-read',120,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const values=request.nextUrl.searchParams.getAll('subOrderId');if(values.length!==1)throw new ServiceFeedbackProblem(400,'SHIPMENT_REQUIRED')
  return reply({success:true,data:await db.$transaction(tx=>readServiceFeedback(tx,who,id,values[0],key))})
 }catch(e){return error(e)}
}
export async function POST(request:NextRequest,{params}:Context){
 try{
  const who=await buyer(request),{id}=await params,key=intentKey(request.headers.get('Idempotency-Key'),true)!
  const rl=checkRateLimit(request,'service-feedback-file',20,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const v=serviceFeedbackInput.safeParse(await request.json().catch(()=>null))
  if(!v.success)throw new ServiceFeedbackProblem(422,'INVALID_SERVICE_FEEDBACK')
  let result
  try{result=await checkoutTransaction(true,tx=>fileServiceFeedback(tx,who,id,key,v.data))}
  catch(e){
   // Known concurrent insert or busy/ambiguous commit: do not start another filing.
   if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
   const verified=await db.$transaction(tx=>readServiceFeedback(tx,who,id,v.data.subOrderId,null))
   if(!verified.receipt)throw e
   const receipt=await db.orderServiceFeedback.findFirst({where:{id:verified.receipt.id,buyerId:who},select:{requestKey:true}})
   if(receipt?.requestKey!==key)throw new ServiceFeedbackProblem(409,'SHIPMENT_FEEDBACK_ALREADY_FILED')
   if(verified.receipt.deliveryRating!==v.data.deliveryRating||verified.receipt.supplierRating!==v.data.supplierRating||verified.receipt.productQualityRating!==(v.data.productQualityRating??null)||verified.receipt.comment!==(v.data.comment??''))throw new ServiceFeedbackProblem(409,'SERVICE_FEEDBACK_INTENT_CHANGED')
   result={created:false,data:verified}
  }
  return reply({success:true,...result},result.created?201:200)
 }catch(e){return error(e)}
}
