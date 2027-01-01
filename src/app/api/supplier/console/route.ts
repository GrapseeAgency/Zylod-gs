import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {sellerConsole,ConsoleIssue} from '@/lib/verified-supplier-console'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED',readAccess:false},403);const g=checkRateLimit(r,'verified-supplier-console',120,60000);if(!g.ok)return rateLimitResponse(g);return json({success:true,data:await sellerConsole(a.user.id,r.nextUrl.searchParams)})}catch(e){return e instanceof ConsoleIssue?json({code:e.code,...e.extras},e.status):json({code:'SUPPLIER_CONSOLE_UNAVAILABLE'},503)}}
