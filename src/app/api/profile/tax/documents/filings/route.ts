import {NextRequest} from 'next/server'
import {actor,key,json,failure} from '@/lib/tax-reference-http'
import {TaxProblem} from '@/lib/tax-reference-register'
import {certificateView,originalCertificate,fileCertificate} from '@/lib/tax-certificate-filing'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
export async function GET(r:NextRequest){try{const a=await actor(r),k=key(r),rl=checkRateLimit(r,'tax-certificate-reads',80,60000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new TaxProblem(400,'TAX_QUERY_INVALID');return json({success:true,data:k?await originalCertificate(a,k):await certificateView(a)})}catch(e){return failure(e)}}
export async function POST(r:NextRequest){try{const a=await actor(r),k=key(r,true)!,rl=checkRateLimit(r,'tax-certificate-writes',12,60000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new TaxProblem(400,'TAX_QUERY_INVALID');return json({success:true,data:await fileCertificate(a,k,r)},201)}catch(e){return failure(e)}}
