import {NextRequest} from 'next/server'
import {ownedStockHttp} from '@/lib/owned-stock-http'
export const GET=(r:NextRequest)=>ownedStockHttp(r,'register')
