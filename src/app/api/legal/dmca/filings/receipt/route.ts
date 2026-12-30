import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { failed,filingKey,json,notFound,receiptKey,recover } from '@/lib/dmca-filing'

/** Safe after restart: GET cannot turn a lookup into a new submission. */
export async function GET(request:NextRequest){
 const auth=await authenticateRequest(request)
 if(!auth.authenticated||!auth.user)return json({error:'Sign in to recover this receipt.'},401)
 const key=request.headers.get('Idempotency-Key')
 if(!key||!filingKey(key))return json({error:'A filing key is required.',code:'invalid_filing_key'},400)
 try{
  const data=await recover(db,receiptKey(auth.user.id,key),auth.user.id)
  if(!data)throw notFound()
  return json({success:true,replayed:true,data})
 }catch(err){return failed(err)}
}
