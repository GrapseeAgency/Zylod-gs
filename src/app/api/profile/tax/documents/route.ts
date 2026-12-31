import {NextRequest} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {docs} from '@/lib/tax-reference-register'
import {actor,json,failure} from '@/lib/tax-reference-http'
export async function GET(r:NextRequest){try{const a=await actor(r),rl=checkRateLimit(r,'tax-document-register',90,60000);if(!rl.ok)return rateLimitResponse(rl);return json({success:true,data:await db.$transaction(tx=>docs(tx,a,r.nextUrl.searchParams))})}catch(e){return failure(e)}}
