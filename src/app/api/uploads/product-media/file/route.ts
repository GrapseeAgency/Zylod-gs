import {NextRequest} from 'next/server'
import {assetHttp} from '@/lib/reviewed-public-asset-http'
export const POST=(r:NextRequest)=>assetHttp(r,true)
