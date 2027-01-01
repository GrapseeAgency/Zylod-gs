import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {db} from './db'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {StockIssue} from './owned-stock-register'
import {financeReportPeriod,sellerFinanceCsv,sellerFinanceReport} from './seller-finance-report'
const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}
const j=(x:unknown,s:number)=>NextResponse.json(x,{status:s,headers})
export async function financeReportHttp(r:NextRequest,csv:boolean){
 try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return j({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return j({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const lim=checkRateLimit(r,'approved-seller-finance-report',90,60000);if(!lim.ok)return rateLimitResponse(lim)
  const period=financeReportPeriod(r.nextUrl.searchParams),owner=a.user.id,data=await db.$transaction(tx=>sellerFinanceReport(tx,owner,period),{timeout:15000})
  if(!csv)return j({success:true,data},200)
  const suffix=period.from&&period.to?period.from+'_to_'+period.to:'all-recorded-dates';return new NextResponse(sellerFinanceCsv(data),{status:200,headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="zylod-seller-report-'+suffix+'.csv"'}})
 }catch(e){if(e instanceof StockIssue)return j({code:e.code},e.status);return j({code:'FINANCE_REPORT_UNAVAILABLE'},503)}
}
