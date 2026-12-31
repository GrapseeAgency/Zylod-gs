import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {FundingProblem} from './wallet-funding-filings'
export const key=(r:NextRequest,required=false)=>{const k=r.headers.get('Idempotency-Key');if(!k&&required)throw new FundingProblem(428,'FUNDING_REVIEW_REQUIRED');if(k!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(k))throw new FundingProblem(400,'FUNDING_KEY_INVALID');return k}
const reply=(d:unknown,status:number)=>NextResponse.json(d,{status,headers:{'Cache-Control':'private, no-store',Vary:'Authorization, Cookie'}})
export async function fundingRequest(r:NextRequest,write:boolean,f:(a:{id:string;role:string})=>Promise<unknown>){try{const auth=await authenticateRequest(r);if(!auth.authenticated||!auth.user)throw new FundingProblem(401,'SIGN_IN_REQUIRED');const rate=checkRateLimit(r,write?'wallet-topup-claim':'owner-funding-archive',write?10:100,60000);if(!rate.ok)return rateLimitResponse(rate)
 return reply({success:true,data:await f({id:auth.user.id,role:auth.user.userType})},write?201:200)
 }catch(e){return e instanceof FundingProblem?reply({error:e.code,code:e.code},e.status):reply({error:'Funding record unavailable',code:'FUNDING_UNAVAILABLE'},503)}}
