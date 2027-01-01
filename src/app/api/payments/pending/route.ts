import {NextRequest} from 'next/server'
import {listAttempts} from '@/lib/payment-attempts'
export const GET=(req:NextRequest)=>listAttempts(req,'pending')
