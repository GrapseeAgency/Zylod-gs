import { NextRequest, NextResponse } from 'next/server'
import { validAskKey } from '@/lib/product-question-filing'
import { POST as productQuestion } from '../route'

/** Native clients must not fall back to the old ask path: older deployments
 * do not implement an exact historical filing receipt. */
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
  const key=request.headers.get('Idempotency-Key')
  if(!key || !validAskKey(key))return NextResponse.json({error:'An original question filing key is required.'},{status:400,headers:{'Cache-Control':'no-store'}})
  return productQuestion(request,context)
}
