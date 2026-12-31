import {NextRequest} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {detail,TaxProblem} from '@/lib/tax-reference-register'
import {actor,json,failure} from '@/lib/tax-reference-http'
export async function GET(r:NextRequest,{params}:{params:Promise<{id:string}>}){try{const a=await actor(r),rl=checkRateLimit(r,'tax-document-detail',90,60000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new TaxProblem(400,'TAX_QUERY_INVALID');const {id}=await params;return json({success:true,data:await db.$transaction(tx=>detail(tx,a,id))})}catch(e){return failure(e)}}
