import {NextRequest} from 'next/server'
import {fileProof,getProof} from '@/lib/payment-attempt-proof'
type C={params:Promise<{id:string}>}
export async function GET(req:NextRequest,{params}:C){return getProof(req,(await params).id,false,false)}
export async function POST(req:NextRequest,{params}:C){return fileProof(req,(await params).id)}
