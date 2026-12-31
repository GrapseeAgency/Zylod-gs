import {NextRequest,NextResponse} from 'next/server'
import {Prisma,type supplierLicenseFilings} from '@prisma/client'
import {z} from 'zod'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {invalidateKycCaches} from '@/lib/kyc-private'
import {updateSupplierIdentity} from '@/lib/profile-identity'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
class Problem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const json=(d:unknown,s=200)=>NextResponse.json(d,{status:s,headers:{'Cache-Control':'private, no-store'}})
const fail=(e:unknown)=>e instanceof Problem?json({error:e.code,code:e.code},e.status):json({error:'Registration change unconfirmed. Check the original record.',code:'LICENSE_UNAVAILABLE'},503)
const where=(userId:string,requestKey:string)=>({userId_requestKey:{userId,requestKey}})
const mask=(s:string)=>s.length>4?'••••'+Array.from(s).slice(-4).join(''):'••••'
const receipt=(r:supplierLicenseFilings)=>({id:r.id,ownerId:r.userId,supplierProfileId:r.supplierProfileId,source:'owner_reported_trade_license_change',previous:{revision:r.previousRevision,masked:r.previousMasked},result:{revision:r.resultingRevision,masked:r.resultingMasked},verificationBefore:r.verificationBefore,verificationAfter:r.verificationAfter,filedAt:r.filedAt.toISOString(),issuerVerified:false})
const shape=z.object({ownerId:z.string().min(1).max(180),supplierProfileId:z.string().min(1).max(180),expectedRevision:z.number().int().min(0).max(2147483646),expectedTradeLicenseNumber:z.string().max(256),tradeLicenseNumber:z.string().min(1).max(60),acceptVerificationReview:z.literal(true)}).strict()
async function actor(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new Problem(401,'SIGN_IN_REQUIRED');if(a.user.userType!=='supplier')throw new Problem(403,'SUPPLIER_REQUIRED');return a.user.id}
const k=(r:NextRequest,need=false)=>{const v=r.headers.get('Idempotency-Key');if(!v&&need)throw new Problem(428,'LICENSE_ORIGINAL_KEY_REQUIRED');if(v!==null&&!/^[a-zA-Z0-9_-]{16,100}$/.test(v))throw new Problem(400,'INVALID_LICENSE_KEY');return v}
export async function GET(r:NextRequest){try{const id=await actor(r),key=k(r),rl=checkRateLimit(r,'owner-license-read',120,60_000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new Problem(400,'INVALID_LICENSE_QUERY')
 if(key){const row=await db.supplierLicenseFilings.findUnique({where:where(id,key)});if(!row)throw new Problem(404,'LICENSE_FILING_NOT_FOUND');return json({success:true,data:receipt(row)})}
 const p=await db.supplierProfiles.findUnique({where:{userId:id},select:{id:true,tradeLicenseRevision:true,tradeLicenseNumber:true,verificationStatus:true}});if(!p)throw new Problem(404,'SUPPLIER_PROFILE_NOT_RECORDED');return json({success:true,data:{ownerId:id,supplierProfileId:p.id,revision:p.tradeLicenseRevision,tradeLicenseNumber:p.tradeLicenseNumber,verificationStatus:p.verificationStatus,changeRequiresVerificationReview:true,issuerVerified:false}})
}catch(e){return fail(e)}}
export async function PATCH(r:NextRequest){try{const id=await actor(r),key=k(r,true)!,rl=checkRateLimit(r,'owner-license-write',24,60_000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new Problem(400,'INVALID_LICENSE_QUERY')
 // Once a filing exists the only supported operation for this key is a private read.
 // This avoids retaining old/new private identifiers, even as reusable matching hashes.
 if(await db.supplierLicenseFilings.findUnique({where:where(id,key),select:{id:true}}))throw new Problem(409,'READ_ORIGINAL_LICENSE_FILING')
 const b=shape.safeParse(await r.json().catch(()=>null));if(!b.success)throw new Problem(422,'REVIEW_REQUIRED_LICENSE_FIELDS');const v=b.data
 if(v.ownerId!==id)throw new Problem(409,'ACCOUNT_CHANGED');if(v.tradeLicenseNumber.trim()!==v.tradeLicenseNumber||/[\u0000-\u001f\u007f]/.test(v.tradeLicenseNumber)||v.tradeLicenseNumber===v.expectedTradeLicenseNumber)throw new Problem(422,'NEW_LICENSE_NUMBER_REQUIRED')
 let result;try{result=await checkoutTransaction(true,async tx=>{if(await tx.supplierLicenseFilings.findUnique({where:where(id,key),select:{id:true}}))throw new Problem(409,'READ_ORIGINAL_LICENSE_FILING')
  const p=await tx.supplierProfiles.findUnique({where:{userId:id},select:{id:true,tradeLicenseNumber:true,tradeLicenseRevision:true,verificationStatus:true}});if(!p)throw new Problem(404,'SUPPLIER_PROFILE_NOT_RECORDED')
  if(p.id!==v.supplierProfileId||p.tradeLicenseNumber!==v.expectedTradeLicenseNumber||p.tradeLicenseRevision!==v.expectedRevision)throw new Problem(409,'REVIEWED_LICENSE_CHANGED')
  const {profile}=await updateSupplierIdentity(tx,id,{tradeLicenseNumber:v.tradeLicenseNumber});if(profile.tradeLicenseRevision!==v.expectedRevision+1)throw new Problem(409,'REVIEWED_LICENSE_CHANGED')
  return tx.supplierLicenseFilings.create({data:{userId:id,supplierProfileId:p.id,requestKey:key,previousRevision:p.tradeLicenseRevision,resultingRevision:profile.tradeLicenseRevision,previousMasked:mask(p.tradeLicenseNumber),resultingMasked:mask(profile.tradeLicenseNumber),verificationBefore:p.verificationStatus,verificationAfter:profile.verificationStatus}})
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  if(await db.supplierLicenseFilings.findUnique({where:where(id,key),select:{id:true}}))throw new Problem(409,'READ_ORIGINAL_LICENSE_FILING');throw e}
 invalidateKycCaches();return json({success:true,data:receipt(result)},201)
}catch(e){return fail(e)}}
