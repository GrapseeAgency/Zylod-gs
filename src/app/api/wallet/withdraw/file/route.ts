import type {NextRequest} from 'next/server'
import {fileWithdrawalRequest} from '@/lib/withdrawal-request-http'
export const POST=(request:NextRequest)=>fileWithdrawalRequest(request,'supplier',true)
