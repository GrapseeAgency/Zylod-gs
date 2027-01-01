import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest){try{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403)
 const g=checkRateLimit(r,'listing-creation-original',120,60000);if(!g.ok)return rateLimitResponse(g)
 const key=r.headers.get('Idempotency-Key');if(!key||!/^[A-Za-z0-9_-]{16,100}$/.test(key)||[...r.nextUrl.searchParams.keys()].length)return json({code:'INVALID_LISTING_ORIGINAL'},400)
 const owner=a.user.id,p=await db.supplierProfiles.findUnique({where:{userId:owner},select:{id:true}});if(!p)return json({code:'LISTING_ORIGINAL_NOT_FOUND'},404)
 const row=await db.sellerProductCreateReceipts.findUnique({where:{supplierId_requestKey:{supplierId:p.id,requestKey:key}}});if(!row||row.actorId!==owner)return json({code:'LISTING_ORIGINAL_NOT_FOUND'},404)
 const j=JSON.parse(row.responseJson);if(j.success!==true||j.data?.id!==row.productId||j.data?.supplierId!==p.id)return json({code:'LISTING_ORIGINAL_UNAVAILABLE'},503)
 return json({...j,ownerId:owner,replayed:true,filedAt:row.createdAt.toISOString(),message:'Original filing only; check the current listing separately.'})
 }catch{return json({code:'LISTING_ORIGINAL_UNAVAILABLE'},503)}}
