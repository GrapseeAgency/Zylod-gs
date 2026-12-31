import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {view,file,original,parse,PrivacyProblem} from '@/lib/account-display-privacy'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function actor(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new PrivacyProblem(401,'SIGN_IN_REQUIRED');if(r.nextUrl.searchParams.size)throw new PrivacyProblem(400,'INVALID_PRIVACY_QUERY');return a.user.id}
function key(r:Request){const k=r.headers.get('Idempotency-Key');if(k!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(k))throw new PrivacyProblem(400,'INVALID_DISPLAY_PRIVACY_KEY');return k}
const fail=(e:unknown)=>e instanceof PrivacyProblem?json({error:e.code,code:e.code},e.status):json({error:'Display settings unconfirmed.',code:'DISPLAY_PRIVACY_UNAVAILABLE'},503)
export async function GET(r:NextRequest){try{const id=await actor(r),k=key(r),rl=checkRateLimit(r,'profile-privacy',60,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const data=await db.$transaction(async tx=>{if(k)return await original(tx,id,k);return await view(tx,id)});return json({success:true,data})
}catch(e){return fail(e)}}
export async function PATCH(r:NextRequest){try{const id=await actor(r),k=key(r);if(!k)throw new PrivacyProblem(428,'REVIEW_DISPLAY_PRIVACY_FIRST');const rl=checkRateLimit(r,'profile-privacy-write',30,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const c=parse(await r.json().catch(()=>null)),result=await file(id,k,c);return json({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
