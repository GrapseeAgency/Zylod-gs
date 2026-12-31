import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {current,IdentityProblem,input,keyOf,recalled,submitIdentity} from '@/lib/reviewed-profile-identity'
const json=(v:unknown,s=200)=>NextResponse.json(v,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function actor(req:NextRequest){const a=await authenticateRequest(req);if(!a.authenticated||!a.user)throw new IdentityProblem(401,'SIGN_IN_REQUIRED');return a.user.id}
function fail(e:unknown){return e instanceof IdentityProblem?json({error:e.code,code:e.code,...e.fields.length&&{fields:e.fields}},e.status):json({error:'Identity unavailable. Check the original before retrying.',code:'IDENTITY_UNAVAILABLE'},503)}
export async function GET(r:NextRequest){try{const owner=await actor(r),rl=checkRateLimit(r,'reviewed-identity-read',180,60_000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new IdentityProblem(400,'INVALID_IDENTITY_QUERY')
 const key=keyOf(r.headers.get('Idempotency-Key'));const data=key?await db.$transaction(tx=>recalled(tx,owner,key)):await db.$transaction(tx=>current(tx,owner));return json({success:true,data})
}catch(e){return fail(e)}}
export async function PATCH(r:NextRequest){try{const owner=await actor(r),key=keyOf(r.headers.get('Idempotency-Key'),true)!,rl=checkRateLimit(r,'reviewed-identity-write',35,60_000);if(!rl.ok)return rateLimitResponse(rl)
 if(r.nextUrl.searchParams.size)throw new IdentityProblem(400,'INVALID_IDENTITY_QUERY');const b=input.safeParse(await r.json().catch(()=>null));if(!b.success)throw new IdentityProblem(422,'REVIEW_ONLY_TARGETED_IDENTITY_FIELDS')
 const result=await submitIdentity(owner,key,b.data);return json({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
