import {NextRequest} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {original,view,exists,amend,parse,TaxProblem} from '@/lib/tax-reference-register'
import {actor,key,json,failure} from '@/lib/tax-reference-http'
export async function GET(r:NextRequest){try{const a=await actor(r),k=key(r),rl=checkRateLimit(r,'tax-register',100,60000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new TaxProblem(400,'TAX_QUERY_INVALID');const data=await db.$transaction(async tx=>{if(k)return await original(tx,a,k);return await view(tx,a)});return json({success:true,data})}catch(e){return failure(e)}}
export async function PATCH(r:NextRequest){try{const a=await actor(r);if(a.role!=='supplier')throw new TaxProblem(403,'TAX_SUPPLIER_REQUIRED');const k=key(r,true)!,rl=checkRateLimit(r,'tax-amendment',30,60000);if(!rl.ok)return rateLimitResponse(rl);if(r.nextUrl.searchParams.size)throw new TaxProblem(400,'TAX_QUERY_INVALID');if(await exists(a,k))throw new TaxProblem(409,'TAX_READ_ORIGINAL');const c=parse(await r.json().catch(()=>null));return json({success:true,data:await amend(a,k,c)},201)}catch(e){return failure(e)}}
export const PUT=PATCH
