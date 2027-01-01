import {NextRequest} from 'next/server'
import {getProof} from '@/lib/payment-attempt-proof'
type C={params:Promise<{id:string}>}
export async function GET(req:NextRequest,{params}:C){return getProof(req,(await params).id,true,false)}
