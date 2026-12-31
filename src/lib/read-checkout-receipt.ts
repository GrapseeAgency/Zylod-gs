import {NextRequest,NextResponse} from 'next/server'
import {requireUserType} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
type Prepared=Response|{replay:()=>Promise<Response|null>}
const reply=(body:unknown,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
/** An authenticated read of the ORIGINAL response to exact reviewed terms. Unknown
 * keys never reserve stock, consume cart rows, create an order or authorize payment.
 * A missing receipt is only "not found now"; an in-flight submit can still commit. */
export async function readCheckoutReceipt(request:NextRequest,prepare:(r:NextRequest,buyerId:string)=>Promise<Prepared>){
  try{
    const auth=await requireUserType(request,['buyer'])
    if(!auth.authenticated||!auth.user)return reply({error:'Sign in as the buyer to read this order receipt.'},401)
    const rl=checkRateLimit(request,'read-checkout-receipt',60,60_000)
    if(!rl.ok)return rateLimitResponse(rl)
    if(!/^[A-Za-z0-9_-]{16,100}$/.test(request.headers.get('Idempotency-Key')??''))return reply({error:'A valid original checkout key is required.'},400)
    const result=await prepare(request,auth.user.id)
    if(result instanceof Response)return result
    return await result.replay()??reply({error:'No receipt is recorded for this checkout yet.',code:'CHECKOUT_RECEIPT_NOT_FOUND'},404)
  }catch{return reply({error:'The checkout receipt could not be read. No order was created by this lookup.'},503)}
}
