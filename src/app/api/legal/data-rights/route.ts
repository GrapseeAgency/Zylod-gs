import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {dashboard,file,history,parseReview,recall,RightsProblem} from '@/lib/privacy-request-intake'
const out=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
const failure=(e:unknown)=>e instanceof RightsProblem?out({error:e.code,code:e.code},e.status):out({error:'Privacy request status unconfirmed.',code:'PRIVACY_INTAKE_UNAVAILABLE'},503)
async function actor(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user||!a.sessionId)throw new RightsProblem(401,'SIGN_IN_REQUIRED');return {id:a.user.id,session:a.sessionId,at:a.credentialVerifiedAt}}
function key(r:Request){const value=r.headers.get('Idempotency-Key');if(value!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(value))throw new RightsProblem(400,'INVALID_PRIVACY_KEY');return value}
export async function GET(r:NextRequest){try{const a=await actor(r),k=key(r),q=r.nextUrl.searchParams,rl=checkRateLimit(r,'privacy-intake-read',120,60_000);if(!rl.ok)return rateLimitResponse(rl)
 if(q.size&&(k||q.get('view')!=='history'))throw new RightsProblem(400,'INVALID_PRIVACY_QUERY')
 const data=await db.$transaction(async tx=>{if(k)return await recall(tx,a.id,k);if(q.size)return await history(tx,a.id,q);return await dashboard(tx,a.id,a.at)});return out({success:true,data})
}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{const a=await actor(r),k=key(r);if(!k)throw new RightsProblem(428,'REVIEW_PRIVACY_REQUEST_FIRST');if(r.nextUrl.searchParams.size)throw new RightsProblem(400,'INVALID_PRIVACY_QUERY')
 const rl=checkRateLimit(r,'privacy-intake-write',15,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const c=await parseReview(r),result=await file(a.id,a.session,k,c);return out({success:true,...result},result.created?201:200)
}catch(e){return failure(e)}}
