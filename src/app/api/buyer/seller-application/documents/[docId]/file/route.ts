import {NextRequest} from 'next/server'
import {sellerApplicationHttp} from '@/lib/seller-application-http'
export async function GET(r:NextRequest,c:{params:Promise<{docId:string}>}){return sellerApplicationHttp(r,'document',(await c.params).docId)}
