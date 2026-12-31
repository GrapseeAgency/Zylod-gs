import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {fileHandle,originalHandle,reviewedHandle} from '@/lib/linked-account-mutation'
import {ProfileIntegrityError} from '@/lib/profile-identity'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function context(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new ProfileIntegrityError('Sign in required.',401,'SIGN_IN_REQUIRED');const k=r.headers.get('Idempotency-Key');if(!k||!(/^[A-Za-z0-9_-]{16,100}$/).test(k)||r.nextUrl.searchParams.size)throw new ProfileIntegrityError('A valid contact edit key is required.',400,'INVALID_CONTACT_EDIT_KEY');return {id:a.user.id,k}}
const fail=(e:unknown)=>e instanceof ProfileIntegrityError?json({error:e.message,code:e.code},e.status):json({error:'Contact edit unconfirmed.',code:'CONTACT_EDIT_UNAVAILABLE'},503)
export async function GET(r:NextRequest){try{const {id,k}=await context(r),rl=checkRateLimit(r,'contact-handle-original',60,60000);if(!rl.ok)return rateLimitResponse(rl);return json({success:true,data:await db.$transaction(tx=>originalHandle(tx,id,k))})}catch(e){return fail(e)}}
export async function POST(r:NextRequest){try{const {id,k}=await context(r),rl=checkRateLimit(r,'contact-handle-reviewed',30,60000);if(!rl.ok)return rateLimitResponse(rl);const c=reviewedHandle.safeParse(await r.json().catch(()=>null));if(!c.success)return json({error:'Invalid contact edit.',code:'INVALID_CONTACT_EDIT'},400);const result=await fileHandle(id,k,c.data);return json({success:true,created:result.created,data:result.data},result.created?201:200)}catch(e){return fail(e)}}
