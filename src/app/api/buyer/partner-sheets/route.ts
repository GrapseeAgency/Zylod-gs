import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {partnerIntent,originalPartner,partnerFile,partnerWindow,PartnerIssue} from '@/lib/buyer-partner-sheets'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
async function handle(req:NextRequest,write:boolean){try{const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);const k=req.headers.get('Idempotency-Key'),q=req.nextUrl.searchParams;if((write||k!==null)&&(!k||!(/^[A-Za-z0-9_-]{16,100}$/).test(k)))return json({code:'ORIGINAL_KEY_REQUIRED'},428);if(k&&q.size)return json({code:'ORIGINAL_KEY_ONLY'},400)
 if(!write)return json({success:true,data:k?await originalPartner(a.user.id,k):await partnerWindow(a.user.id,q)})
 const g=checkRateLimit(req,'issue-private-partner-sheet',45,60000);if(!g.ok)return rateLimitResponse(g);const b=await req.json().catch(()=>null);if(!b||Object.keys(b).sort().join(',')!=='intent,reviewKey'||typeof b.reviewKey!=='string'||!(/^[a-f0-9]{64}$/).test(b.reviewKey))return json({code:'EXACT_REVIEW_REQUIRED'},422);const out=await partnerFile(a.user.id,partnerIntent(b.intent),k!,b.reviewKey);return json({success:true,...out},out.created?201:200)
 }catch(e){return e instanceof PartnerIssue?json({code:e.code},e.status):json({code:'PARTNER_OUTCOME_UNCONFIRMED'},503)}}
export const GET=(r:NextRequest)=>handle(r,false)
export const POST=(r:NextRequest)=>handle(r,true)
