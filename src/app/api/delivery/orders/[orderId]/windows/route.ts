import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {windowsRead,writeWindow,priorWindow,windowKey,windowCommand,WindowProblem,type WindowActor} from '@/lib/driver-windows'
type C={params:Promise<{orderId:string}>}
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function party(r:NextRequest):Promise<WindowActor>{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new WindowProblem(401,'SIGN_IN_REQUIRED')
 const role=a.user.userType;if(role!=='buyer'&&role!=='driver')throw new WindowProblem(403,'SHIPMENT_PARTICIPANTS_ONLY')
 return {id:a.user.id,role}
}
function fail(e:unknown){return e instanceof WindowProblem?json({error:e.code,code:e.code},e.status):json({error:'Appointment could not be confirmed. Read the original filing before submitting again.',code:'DRIVER_WINDOW_UNAVAILABLE'},503)}
export async function GET(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,key=windowKey(r.headers.get('Idempotency-Key'),false),rl=checkRateLimit(r,'assigned-window-read',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 return json({success:true,data:await db.$transaction(tx=>windowsRead(tx,p,orderId,r.nextUrl.searchParams,key))})
}catch(e){return fail(e)}}
export async function POST(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,rl=checkRateLimit(r,'assigned-window-write',60,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const parsed=windowCommand.safeParse(await r.json().catch(()=>null));if(!parsed.success)throw new WindowProblem(422,'REVIEW_SHIPMENT_WINDOW')
 const cmd=parsed.data,key=windowKey(r.headers.get('Idempotency-Key'),cmd.action!=='withdraw_offer')
 let result
 try{result=await checkoutTransaction(true,tx=>writeWindow(tx,p,orderId,key,cmd))}
 catch(e){if(cmd.action==='withdraw_offer'||!key||!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  result=await db.$transaction(tx=>priorWindow(tx,p,orderId,key,cmd));if(!result){
   if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new WindowProblem(409,'WINDOW_CHANGED_RELOAD');throw e}}
 return json({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
