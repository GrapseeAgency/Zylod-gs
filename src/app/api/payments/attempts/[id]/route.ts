import {NextRequest} from 'next/server'
import {attemptDetail} from '@/lib/payment-attempts'
export const GET=async(req:NextRequest,{params}:{params:Promise<{id:string}>})=>attemptDetail(req,(await params).id)
