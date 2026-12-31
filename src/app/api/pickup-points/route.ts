import {NextRequest} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {directory} from '@/lib/supplier-pickup-point'
import {pickupFail,pickupJson} from '@/lib/pickup-http'
export async function GET(r:NextRequest){try{
 const rl=checkRateLimit(r,'public-collection-points',180,60_000);if(!rl.ok)return rateLimitResponse(rl)
 return pickupJson({success:true,data:await db.$transaction(tx=>directory(tx,null,r.nextUrl.searchParams))})
}catch(e){return pickupFail(e)}}
