import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {type Actor,TaxProblem} from './tax-reference-register'
export const json=(d:unknown,s=200)=>NextResponse.json(d,{status:s,headers:{'Cache-Control':'private, no-store'}})
export const failure=(e:unknown)=>e instanceof TaxProblem?json({error:e.code,code:e.code},e.status):json({error:'Tax register unavailable. No filing is confirmed.',code:'TAX_REGISTER_UNAVAILABLE'},503)
export async function actor(r:NextRequest):Promise<Actor>{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)throw new TaxProblem(401,'SIGN_IN_REQUIRED');if(a.user.userType!=='buyer'&&a.user.userType!=='supplier')throw new TaxProblem(403,'TAX_ROLE_UNSUPPORTED');return {id:a.user.id,role:a.user.userType}}
export function key(r:NextRequest,required=false){const k=r.headers.get('Idempotency-Key');if(required&&!k)throw new TaxProblem(428,'TAX_REVIEW_REQUIRED');if(k!==null&&!/^[a-zA-Z0-9_-]{16,100}$/.test(k))throw new TaxProblem(400,'TAX_KEY_INVALID');return k}
