import {NextRequest,NextResponse} from 'next/server'
import {readPartner,PartnerIssue} from '@/lib/buyer-partner-sheets'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}})
export async function GET(r:NextRequest){const rate=checkRateLimit(r,'legacy-read-partner-sheet',60,60000);if(!rate.ok)return rateLimitResponse(rate);try{return json({success:true,data:await readPartner(r.nextUrl.searchParams.get('token'))})}catch(e){return e instanceof PartnerIssue?json({code:e.code},e.status):json({code:'PARTNER_READ_UNAVAILABLE'},503)}}
