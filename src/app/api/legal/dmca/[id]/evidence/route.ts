import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { failed,json,notFound,receiptShape,unavailable } from '@/lib/dmca-filing'

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 const auth=await authenticateRequest(request)
 if(!auth.authenticated||!auth.user)return json({error:'Authentication required.'},401)
 try{
  const {id}=await params
  const row=await db.dmcaFilingReceipts.findFirst({where:{reportId:id,...(auth.user.userType==='admin'?{}:{userId:auth.user.id})},select:{receiptJson:true,evidenceData:true}})
  if(!row||!row.evidenceData)throw notFound()
  const receipt=receiptShape.parse(JSON.parse(row.receiptJson)),meta=receipt.evidence
  if(!meta||receipt.reportId!==id||meta.sizeBytes!==row.evidenceData.length)throw unavailable()
  return new Response(new Uint8Array(row.evidenceData),{headers:{'Content-Type':meta.mimeType,'Content-Length':String(meta.sizeBytes),'Content-Disposition':'attachment','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
 }catch(err){return failed(err)}
}
