import {NextRequest} from 'next/server'
import {key,fundingRequest} from '@/lib/wallet-funding-http'
import {fundingOriginal,fundingView,fund,FundingProblem} from '@/lib/wallet-funding-filings'
export function GET(r:NextRequest){return fundingRequest(r,false,a=>{if(r.nextUrl.searchParams.size)throw new FundingProblem(400,'FUNDING_QUERY_INVALID');const k=key(r);return k?fundingOriginal(a,k):fundingView(a)})}
export function POST(r:NextRequest){return fundingRequest(r,true,a=>{if(r.nextUrl.searchParams.size)throw new FundingProblem(400,'FUNDING_QUERY_INVALID');return fund(a,key(r,true)!,r)})}
