import {NextRequest} from 'next/server'
import {readRefunds} from '@/lib/buyer-refund-register'
export async function GET(req:NextRequest,{params}:{params:Promise<{id:string}>}){return readRefunds(req,(await params).id)}
