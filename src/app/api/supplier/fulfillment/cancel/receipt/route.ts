import {NextRequest} from 'next/server'
import {sellerCancelHttp} from '@/lib/seller-cancel-shipment-http'
export const GET=(r:NextRequest)=>sellerCancelHttp(r,'receipt')
