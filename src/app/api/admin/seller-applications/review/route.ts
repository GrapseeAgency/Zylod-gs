import {NextRequest} from 'next/server'
import {opHttp} from '@/lib/seller-application-operator-http'
export const POST=(r:NextRequest)=>opHttp(r,'review')
