import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {editOriginal,validEditKey} from '@/lib/reviewed-seller-edit'
import {ListingReviewIssue} from '@/lib/approved-listing-review'
const json=(v:unknown,s=200)=>NextResponse.json(v,{status:s,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest,c:{params:Promise<{id:string}>}){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403);const {id}=await c.params,k=r.headers.get('Idempotency-Key');if(!validEditKey(k)||[...r.nextUrl.searchParams.keys()].length)return json({code:'INVALID_EDIT_KEY'},400);const g=checkRateLimit(r,'supplier-edit-original',120,60000);if(!g.ok)return rateLimitResponse(g);const d=await editOriginal(a.user.id,id,k);return d?json({success:true,data:d}):json({code:'EDIT_ORIGINAL_NOT_FOUND'},404)}catch(e){return e instanceof ListingReviewIssue?json({code:e.code},e.status):json({code:'EDIT_ORIGINAL_UNAVAILABLE'},503)}}
