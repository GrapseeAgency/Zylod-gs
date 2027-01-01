import {NextRequest} from 'next/server'
import {sellerFulfillmentHttp} from '@/lib/seller-fulfillment-http'
export const POST=(r:NextRequest)=>sellerFulfillmentHttp(r,'review')
