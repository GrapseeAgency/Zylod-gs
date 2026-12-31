import {NextRequest} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {canPreparePhoto,filePhoto,oldPhoto,photoBook,photoForm,photoKey} from '@/lib/driver-shipment-photo'
import {arg,fail,json,party} from './photo-http'
type C={params:Promise<{orderId:string}>}

export async function GET(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,sub=arg(r,'subOrderId'),key=photoKey(r.headers.get('Idempotency-Key'),false)
 const rl=checkRateLimit(r,'driver-photo-index',150,60_000);if(!rl.ok)return rateLimitResponse(rl)
 return json({success:true,data:await db.$transaction(tx=>photoBook(tx,p,orderId,sub,key))})
}catch(e){return fail(e)}}

export async function POST(r:NextRequest,{params}:C){try{
 const p=await party(r),{orderId}=await params,sub=arg(r,'subOrderId'),k=photoKey(r.headers.get('Idempotency-Key'),true)!
 const rl=checkRateLimit(r,'driver-photo-submit',24,60_000);if(!rl.ok)return rateLimitResponse(rl)
 await db.$transaction(tx=>canPreparePhoto(tx,p,orderId,sub,k))
 const form=await photoForm(r)
 let result
 try{result=await checkoutTransaction(true,tx=>filePhoto(tx,p,orderId,sub,k,form))}
 catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  result=await db.$transaction(tx=>oldPhoto(tx,p,orderId,sub,k,form));if(!result)throw e}
 return json({success:true,...result},result.created?201:200)
}catch(e){return fail(e)}}
