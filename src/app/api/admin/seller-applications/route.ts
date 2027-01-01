import {NextRequest} from 'next/server'
import {opHttp} from '@/lib/seller-application-operator-http'
export const GET=(r:NextRequest)=>opHttp(r,'register')
