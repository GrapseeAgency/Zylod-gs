import {NextRequest,NextResponse} from 'next/server'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {readPartner,PartnerIssue} from '@/lib/buyer-partner-sheets'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}})
// POST carries the link secret in the body, not the URL, and never writes a visit.
export async function POST(req:NextRequest){try{const g=checkRateLimit(req,'read-partner-catalog',90,60000);if(!g.ok)return rateLimitResponse(g);const b=await req.json().catch(()=>null);if(!b||Object.keys(b).join(',')!=='linkToken')throw new PartnerIssue(404,'PARTNER_SHEET_UNAVAILABLE');return json({success:true,data:await readPartner(b.linkToken)})}catch(e){return e instanceof PartnerIssue?json({code:e.code},e.status):json({code:'PARTNER_READ_UNAVAILABLE'},503)}}
