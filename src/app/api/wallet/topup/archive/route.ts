import {NextRequest} from 'next/server'
import {fundingRequest} from '@/lib/wallet-funding-http'
import {fundingArchive} from '@/lib/wallet-funding-filings'
export const GET=(r:NextRequest)=>fundingRequest(r,false,a=>fundingArchive(a,r.nextUrl.searchParams))
