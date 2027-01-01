import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {partnerWindow} from '@/lib/buyer-partner-sheets'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);try{const d=await partnerWindow(a.user.id,new URLSearchParams({limit:'1'}));return json({success:true,data:d.rows[0]??null,source:'reviewed_partner_sheets'})}catch{return json({code:'PARTNER_SHEETS_UNAVAILABLE'},503)}}
async function review(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);const g=checkRateLimit(r,'wishlist-share',10,60000);if(!g.ok)return rateLimitResponse(g);return json({code:'REVIEW_EXACT_PARTNER_SHEET_FIRST',reviewRequired:true},428)}
export const POST=review
export const DELETE=review
