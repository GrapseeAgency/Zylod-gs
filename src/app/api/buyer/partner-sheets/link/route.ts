import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {PartnerIssue,selectedPartnerLink} from '@/lib/buyer-partner-sheets'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}})
// Deliberate owner read of the selected issued link. Never rotates, issues, or reactivates.
export async function GET(r:NextRequest){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);const g=checkRateLimit(r,'exact-owner-partner-link',45,60000);if(!g.ok)return rateLimitResponse(g);const q=r.nextUrl.searchParams;if(q.size!==1||!q.get('id'))return json({code:'EXACT_GRANT_REQUIRED'},400);return json({success:true,data:await selectedPartnerLink(a.user.id,q.get('id')!)})}catch(e){return e instanceof PartnerIssue?json({code:e.code},e.status):json({code:'PARTNER_READ_UNAVAILABLE'},503)}}
