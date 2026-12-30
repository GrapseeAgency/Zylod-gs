import type { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { acquireCheckoutKey, checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'

export class RfqContractError extends Error {
  constructor(message:string, public status=409, public available?:number,public code?:string) { super(message); this.name='RfqContractError' }
}
export async function rfqTransaction<T>(id:string,work:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T> {
  // The in-process queue limits contention; the guarded RFQ row updates inside
  // every transaction are the cross-process authority for quote/award/convert.
  const release=await acquireCheckoutKey('rfq:'+id,'write')
  try{return await checkoutTransaction(true,work)}finally{release()}
}
export function rfqErrorResponse(error:unknown):NextResponse|null {
  if(error instanceof RfqContractError)return NextResponse.json({error:error.message,...(error.code?{code:error.code}:{}),...(error.available===undefined?{}:{available:error.available})},{status:error.status})
  if(isCheckoutBusy(error))return NextResponse.json({error:'This quote is temporarily busy. Refresh the request and try again.'},{status:503,headers:{'Retry-After':'2'}})
  return null
}
