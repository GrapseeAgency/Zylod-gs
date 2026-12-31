import {NextRequest} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {photoContent} from '@/lib/driver-shipment-photo'
import {arg,fail,party} from '../../photo-http'
export async function GET(r:NextRequest,{params}:{params:Promise<{orderId:string;assetId:string}>}){try{
 const p=await party(r),{orderId,assetId}=await params,sub=arg(r,'subOrderId'),token=arg(r,'grant')
 const rl=checkRateLimit(r,'driver-photo-view',160,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const jpeg=await db.$transaction(tx=>photoContent(tx,p,orderId,sub,assetId,token))
 return new Response(new Uint8Array(jpeg),{headers:{'Content-Type':'image/jpeg','Content-Length':String(jpeg.length),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Disposition':'inline; filename="shipment-photo.jpg"'}})
}catch(e){return fail(e)}}
