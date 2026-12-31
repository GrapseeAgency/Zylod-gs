import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {AvatarProblem,avatarKey,avatarRead,earlier,fileAvatar,normaliseAvatar,parseUpload,removal} from '@/lib/reviewed-profile-avatar'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
async function actor(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new AvatarProblem(401,'SIGN_IN_REQUIRED');const expected=r.headers.get('X-Profile-Owner');if(expected&&expected!==a.user.id)throw new AvatarProblem(409,'ACCOUNT_CHANGED');return a.user.id}
function fail(e:unknown){return e instanceof AvatarProblem?json({error:e.code,code:e.code},e.status):json({error:'Avatar change could not be confirmed. Read the original before retrying.',code:'PROFILE_AVATAR_UNAVAILABLE'},503)}
export async function GET(r:NextRequest){try{const user=await actor(r),rl=checkRateLimit(r,'reviewed-avatar-read',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 if(r.nextUrl.searchParams.size)throw new AvatarProblem(400,'INVALID_AVATAR_QUERY')
 return json({success:true,data:await db.$transaction(tx=>avatarRead(tx,user,avatarKey(r.headers.get('Idempotency-Key'))))})
}catch(e){return fail(e)}}
async function write(r:NextRequest,op:'remove'|'replace'){try{
 const user=await actor(r),key=avatarKey(r.headers.get('Idempotency-Key'),true)!,rl=checkRateLimit(r,'reviewed-avatar-write',24,60_000);if(!rl.ok)return rateLimitResponse(rl)
 let basis:{expectedRevision:number;expectedAvatarUrl:string|null};let digest:string|null=null;let img:Awaited<ReturnType<typeof normaliseAvatar>>|null=null
 if(op==='remove'){const b=removal.safeParse(await r.json().catch(()=>null));if(!b.success)throw new AvatarProblem(422,'REVIEW_AVATAR_REMOVAL');basis=b.data}
 else{const v=await parseUpload(r);basis=v.basis;digest=v.source.digest
  const prior=await db.$transaction(tx=>earlier(tx,user,key,op,basis,digest));if(prior)return json({success:true,...prior});img=await normaliseAvatar(v.source)}
 let result;try{result=await checkoutTransaction(true,tx=>fileAvatar(tx,user,key,op,basis,digest,img))}catch(e){
  const unique=e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002';if(!unique&&!isCheckoutBusy(e))throw e
  result=await db.$transaction(tx=>earlier(tx,user,key,op,basis,digest));if(!result){if(unique)throw new AvatarProblem(409,'AVATAR_CHANGED');throw e}}
 return json({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
export async function POST(r:NextRequest){return write(r,'replace')}
export async function DELETE(r:NextRequest){return write(r,'remove')}
