import {NextRequest} from 'next/server'
import {assetHttp} from '@/lib/reviewed-public-asset-http'
export const GET=(r:NextRequest)=>assetHttp(r,false)
