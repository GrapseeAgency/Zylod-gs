import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {attemptsRead,fileAttempt,priorAttempt,attemptKey,attemptCommand,AttemptProblem,type AttemptParty} from '@/lib/driver-shipment-attempt'
type C={params:Promise<{orderId:string}>}
const res=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function party(r:NextRequest):Promise<AttemptParty>{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new AttemptProblem(401,'SIGN_IN_REQUIRED')
 const role=a.user.userType;if(role!=='buyer'&&role!=='driver')throw new AttemptProblem(403,'SHIPMENT_PARTICIPANTS_ONLY')
 return {id:a.user.id,role}
}
function fail(e:unknown){return e instanceof AttemptProblem?res({error:e.code,code:e.code},e.status):res({error:'Unable to confirm a driver report. Check the original filing before submitting.',code:'DELIVERY_ATTEMPT_UNAVAILABLE'},503)}
export async function GET(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,k=attemptKey(r.headers.get('Idempotency-Key'),false),rl=checkRateLimit(r,'shipment-attempt-read',150,60_000);if(!rl.ok)return rateLimitResponse(rl)
 return res({success:true,data:await db.$transaction(tx=>attemptsRead(tx,p,orderId,r.nextUrl.searchParams,k))})
}catch(e){return fail(e)}}
export async function POST(r:NextRequest,{params}:C){try{
 const p=await party(r);if(p.role!=='driver')throw new AttemptProblem(403,'DRIVER_FILING_ONLY')
 const {orderId}=await params,k=attemptKey(r.headers.get('Idempotency-Key'),true)!,rl=checkRateLimit(r,'shipment-attempt-file',40,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const b=attemptCommand.safeParse(await r.json().catch(()=>null));if(!b.success)throw new AttemptProblem(422,'REVIEW_ATTEMPT_REASON_TIME_AND_ASSIGNMENT')
 let result
 try{result=await checkoutTransaction(true,tx=>fileAttempt(tx,p,orderId,k,b.data))}
 catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  result=await db.$transaction(tx=>priorAttempt(tx,p,orderId,k,b.data));if(!result){
   if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new AttemptProblem(409,'ATTEMPT_TIME_ALREADY_FILED');throw e}}
 return res({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
