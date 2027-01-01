import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {partnerIntent,previewPartner,PartnerIssue} from '@/lib/buyer-partner-sheets'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
export async function POST(req:NextRequest){try{const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);const g=checkRateLimit(req,'preview-private-partner-sheet',90,60000);if(!g.ok)return rateLimitResponse(g);return json({success:true,data:await previewPartner(a.user.id,partnerIntent(await req.json().catch(()=>null)))})}catch(e){return e instanceof PartnerIssue?json({code:e.code},e.status):json({code:'PARTNER_PREVIEW_UNAVAILABLE'},503)}}
