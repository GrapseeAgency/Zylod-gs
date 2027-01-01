import {NextRequest} from 'next/server'
import {verificationHttp} from '@/lib/supplier-verification-http'
export const GET=(r:NextRequest)=>verificationHttp(r,'register')
