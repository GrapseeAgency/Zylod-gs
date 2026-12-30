import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { failed,historicalDoc,json,notFound,receiptShape,unavailable } from '@/lib/dmca-filing'

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 const auth=await authenticateRequest(request)
 if(!auth.authenticated||!auth.user)return json({error:'Authentication required.'},401)
 try{
  const {id}=await params
  const row=await db.dmcaFilingReceipts.findFirst({where:{reportId:id,...(auth.user.userType==='admin'?{}:{userId:auth.user.id})},select:{receiptJson:true,report:{select:{status:true,updatedAt:true}},policy:{select:{snapshot:true}},declaration:{select:{snapshot:true}}}})
  if(!row)throw notFound()
  const receipt=receiptShape.parse(JSON.parse(row.receiptJson))
  if(receipt.reportId!==id)throw unavailable()
  return json({success:true,data:{receipt,current:{status:row.report.status,updatedAt:row.report.updatedAt},documents:{policy:historicalDoc(row.policy.snapshot,receipt.policy,'dmca_policy'),declaration:historicalDoc(row.declaration.snapshot,receipt.declaration,'dmca_declaration')}}})
 }catch(err){return failed(err)}
}
