import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {chatRead,chatFile,existingMessage,messageKey,messageCommand,ChatProblem,type Party} from '@/lib/assigned-delivery-chat'
type C={params:Promise<{orderId:string}>}
const res=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function party(r:NextRequest):Promise<Party>{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new ChatProblem(401,'SIGN_IN_REQUIRED')
 const role=a.user.userType;if(role!=='buyer'&&role!=='driver')throw new ChatProblem(403,'SHIPMENT_PARTICIPANTS_ONLY')
 return {id:a.user.id,role}
}
function fail(e:unknown){return e instanceof ChatProblem?res({error:e.code,code:e.code},e.status):res({error:'Unable to read the original message. Check its original reference before sending.',code:'DELIVERY_CHAT_UNAVAILABLE'},503)}
export async function GET(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,k=messageKey(r.headers.get('Idempotency-Key'),false),rl=checkRateLimit(r,'shipment-chat-read',150,60_000);if(!rl.ok)return rateLimitResponse(rl)
 return res({success:true,data:await db.$transaction(tx=>chatRead(tx,p,orderId,r.nextUrl.searchParams,k))})
}catch(e){return fail(e)}}
export async function POST(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,k=messageKey(r.headers.get('Idempotency-Key'),true)!,rl=checkRateLimit(r,'shipment-chat-file',60,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const b=messageCommand.safeParse(await r.json().catch(()=>null));if(!b.success)throw new ChatProblem(422,'ENTER_MESSAGE_AND_REVIEW_ASSIGNMENT')
 let result
 try{result=await checkoutTransaction(true,tx=>chatFile(tx,p,orderId,k,b.data))}
 catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  result=await db.$transaction(tx=>existingMessage(tx,p,orderId,k,b.data));if(!result)throw e}
 return res({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
