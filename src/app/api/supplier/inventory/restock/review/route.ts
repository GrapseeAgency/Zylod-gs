import {NextRequest} from 'next/server'
import {ownedStockHttp} from '@/lib/owned-stock-http'
export const POST=(r:NextRequest)=>ownedStockHttp(r,'review')
