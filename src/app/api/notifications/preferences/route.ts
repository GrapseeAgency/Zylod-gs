import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {file,keyOf,parseCommand,PreferenceProblem,recall,view} from '@/lib/reviewed-notification-preferences'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function actor(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new PreferenceProblem(401,'SIGN_IN_REQUIRED');if(r.nextUrl.searchParams.size)throw new PreferenceProblem(400,'INVALID_PREFERENCE_QUERY');return a.user.id}
function fail(e:unknown){return e instanceof PreferenceProblem?json({error:e.code,code:e.code,...e.fields.length&&{fields:e.fields}},e.status):json({error:'Preference record unconfirmed. Read the original before attempting another change.',code:'PREFERENCE_UNAVAILABLE'},503)}
export async function GET(r:NextRequest){try{const id=await actor(r),key=keyOf(r.headers.get('Idempotency-Key')),rl=checkRateLimit(r,'notice-preference-read',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const data=key?await db.$transaction(tx=>recall(tx,id,key)):await db.$transaction(tx=>view(tx,id));return json({success:true,data})
}catch(e){return fail(e)}}
export async function PATCH(r:NextRequest){try{const id=await actor(r),key=keyOf(r.headers.get('Idempotency-Key'),true)!,rl=checkRateLimit(r,'notice-preference-write',45,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const cmd=await parseCommand(r),result=await file(id,key,cmd);return json({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
