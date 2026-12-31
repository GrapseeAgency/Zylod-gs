import type {NextRequest} from 'next/server'
import {readWithdrawalRequest} from '@/lib/withdrawal-request-http'
export const GET=(request:NextRequest)=>readWithdrawalRequest(request,'supplier')
