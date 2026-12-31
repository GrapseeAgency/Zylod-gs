import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {preferenceKey,priorPreference,PreferenceProblem} from '@/lib/buyer-reschedule-filing'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
// Original receipt only, never an order, audit, preference or notification writer.
export async function GET(r:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='buyer')return json({code:'BUYER_ONLY'},403)
  const rl=checkRateLimit(r,'reschedule-original-read',120,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const key=preferenceKey(r.headers.get('Idempotency-Key'),true)!,{id}=await params,buyer=a.user.id,data=await db.$transaction(tx=>priorPreference(tx,buyer,id,key))
  return data?json({success:true,data}):json({code:'RESCHEDULE_FILING_NOT_FOUND'},404)
 }catch(e){return e instanceof PreferenceProblem?json({code:e.code},e.status):json({code:'RESCHEDULE_RECEIPT_UNAVAILABLE'},503)}
}
