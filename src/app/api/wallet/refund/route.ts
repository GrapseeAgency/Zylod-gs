import {NextRequest} from 'next/server'
import {readRefunds} from '@/lib/buyer-refund-register'
export const GET=(req:NextRequest)=>readRefunds(req)
