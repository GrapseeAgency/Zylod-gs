import {NextRequest} from 'next/server'
import {sellerApplicationHttp} from '@/lib/seller-application-http'
export const GET=(r:NextRequest)=>sellerApplicationHttp(r,'receipt')
