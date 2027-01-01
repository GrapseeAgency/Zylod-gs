import {NextRequest} from 'next/server'
import {sellerFulfillmentHttp} from '@/lib/seller-fulfillment-http'
export const GET=(r:NextRequest)=>sellerFulfillmentHttp(r,'register')
