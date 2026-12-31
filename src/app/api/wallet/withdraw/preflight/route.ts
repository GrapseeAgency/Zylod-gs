import type {NextRequest} from 'next/server'
import {getWithdrawalPreflight} from '@/lib/withdrawal-request-http'
export const GET=(r:NextRequest)=>getWithdrawalPreflight(r,'supplier')
