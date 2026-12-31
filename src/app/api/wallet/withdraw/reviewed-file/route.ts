import type {NextRequest} from 'next/server'
import {fileWithdrawalRequest} from '@/lib/withdrawal-request-http'
export const POST=(r:NextRequest)=>fileWithdrawalRequest(r,'supplier',true,true)
