import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {ApplicationIssue} from './seller-application'
import {operatorWindow,operatorReview,reviewOriginal} from './seller-application-review'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
const j=(v:unknown,s=200)=>NextResponse.json(v,{status:s,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
export async function opHttp(r:NextRequest,mode:'register'|'review'|'receipt'){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return j({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='admin')return j({code:'OPERATOR_REQUIRED'},403)
 if(mode==='register')return j({success:true,data:await operatorWindow(r.nextUrl.searchParams)})
 const k=r.headers.get('Idempotency-Key');if(r.nextUrl.searchParams.size||!k||!/^[A-Za-z0-9_-]{16,100}$/.test(k))return j({code:'ORIGINAL_KEY_REQUIRED'},428)
 if(mode==='receipt')return j({success:true,data:await reviewOriginal(a.user.id,k)});const g=checkRateLimit(r,'review-seller-applications',40,60000);if(!g.ok)return rateLimitResponse(g)
 return j({success:true,data:await operatorReview(a.user.id,k,await r.json().catch(()=>null))},201)
 }catch(e){return e instanceof ApplicationIssue?j({code:e.code},e.status):j({code:'REVIEW_UNAVAILABLE'},503)}}
