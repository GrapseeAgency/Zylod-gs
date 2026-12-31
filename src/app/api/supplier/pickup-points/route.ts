import {NextRequest} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {directory,pickupKey,pointCreate,pointUpdate,createPoint,previousPoint,updatePoint,PickupProblem} from '@/lib/supplier-pickup-point'
import {pickupFail,pickupJson,pickupParty} from '@/lib/pickup-http'
export async function GET(r:NextRequest){try{
 const p=await pickupParty(r,true),rl=checkRateLimit(r,'supplier-collection-read',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const key=pickupKey(r.headers.get('Idempotency-Key'),false);if(key&&r.nextUrl.searchParams.size)throw new PickupProblem(400,'INVALID_PICKUP_QUERY')
 return pickupJson({success:true,data:await db.$transaction(tx=>directory(tx,p.id,r.nextUrl.searchParams,key))})
}catch(e){return pickupFail(e)}}
export async function POST(r:NextRequest){try{
 const p=await pickupParty(r,true),rl=checkRateLimit(r,'supplier-collection-write',45,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const key=pickupKey(r.headers.get('Idempotency-Key'))!,v=pointCreate.safeParse(await r.json().catch(()=>null));if(!v.success)throw new PickupProblem(422,'REVIEW_PUBLIC_COLLECTION_DETAILS')
 let result;try{result=await checkoutTransaction(true,tx=>createPoint(tx,p.id,key,v.data.details))}catch(e){
 if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
 result=await db.$transaction(tx=>previousPoint(tx,p.id,key,v.data.details));if(!result)throw e}
 return pickupJson({success:true,...result},result.created?201:200)
}catch(e){return pickupFail(e)}}
export async function PATCH(r:NextRequest){try{
 const p=await pickupParty(r,true),rl=checkRateLimit(r,'supplier-collection-write',45,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const v=pointUpdate.safeParse(await r.json().catch(()=>null));if(!v.success)throw new PickupProblem(422,'REVIEW_PUBLIC_COLLECTION_DETAILS')
 return pickupJson({success:true,data:await checkoutTransaction(true,tx=>updatePoint(tx,p.id,v.data))})
}catch(e){return pickupFail(e)}}
