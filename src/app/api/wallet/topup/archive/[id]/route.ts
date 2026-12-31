import {NextRequest} from 'next/server'
import {fundingRequest} from '@/lib/wallet-funding-http'
import {fundingDetail} from '@/lib/wallet-funding-filings'
export async function GET(r:NextRequest,c:{params:Promise<{id:string}>}){return fundingRequest(r,false,async a=>fundingDetail(a,(await c.params).id))}
