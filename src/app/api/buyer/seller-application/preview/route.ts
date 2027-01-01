import {NextRequest} from 'next/server'
import {sellerApplicationHttp} from '@/lib/seller-application-http'
export const POST=(r:NextRequest)=>sellerApplicationHttp(r,'preview')
