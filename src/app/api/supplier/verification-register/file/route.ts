import {NextRequest} from 'next/server'
import {verificationHttp} from '@/lib/supplier-verification-http'
export const POST=(r:NextRequest)=>verificationHttp(r,'file')
