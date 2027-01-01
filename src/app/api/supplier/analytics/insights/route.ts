import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {db} from '@/lib/db'
import {StockIssue} from '@/lib/owned-stock-register'
import {salesInsights,salesPeriod} from '@/lib/approved-seller-insights'
const reply=(v:unknown,s=200)=>NextResponse.json(v,{status:s,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
export async function GET(r:NextRequest){
 try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return reply({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return reply({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const limit=checkRateLimit(r,'seller-sales-insights',90,60000);if(!limit.ok)return rateLimitResponse(limit)
  const owner=a.user.id,period=salesPeriod(r.nextUrl.searchParams);return reply({success:true,data:await db.$transaction(tx=>salesInsights(tx,owner,period))})
 }catch(e){if(e instanceof StockIssue)return reply({code:e.code},e.status);return reply({code:'SALES_REPORT_UNAVAILABLE'},503)}
}
