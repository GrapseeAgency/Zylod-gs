import {NextRequest} from 'next/server'
import {sellerCancelHttp} from '@/lib/seller-cancel-shipment-http'
export const POST=(r:NextRequest)=>sellerCancelHttp(r,'review')
