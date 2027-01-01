import {NextRequest} from 'next/server'
import {financeReportHttp} from '@/lib/seller-finance-report-http'
export const GET=(r:NextRequest)=>financeReportHttp(r,false)
