import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { recordDmcaIntake } from '@/lib/dmca-intake'
import { currentPublications,evidenceLimits,failed,filingKey,FilingError,json,matchReviewed,readFiling,receiptKey,receiptShape,recover } from '@/lib/dmca-filing'

export async function GET(){
 try{const {policy,declaration}=await currentPublications(db);return json({success:true,data:{policy:policy.document,declaration:declaration.document,evidence:evidenceLimits}})}
 catch(err){return failed(err)}
}
export async function POST(request:NextRequest){
 const auth=await authenticateRequest(request)
 if(!auth.authenticated||!auth.user)return json({error:'Sign in to file or recover this signed report.'},401)
 const key=request.headers.get('Idempotency-Key'),userId=auth.user.id
 if(!key||!filingKey(key))return json({error:'A filing key is required.',code:'invalid_filing_key'},400)
 const id=receiptKey(userId,key)
 try{
  const draft=await readFiling(request)
  const previous=await recover(db,id,userId,draft.fingerprint)
  if(previous)return json({success:true,replayed:true,data:previous})
  if(draft.recoverOnly)throw new FilingError(409,'filing_not_found','No original report receipt was found.')
  const rl=checkRateLimit(request,'copyright-filing',5,60_000)
  if(!rl.ok)return rateLimitResponse(rl)
  try{
   const result=await db.$transaction(async tx=>{
    // The unique receipt identity guards the transaction containing the report,
    // intake queue, exact publications and optional private evidence.
    const prior=await recover(tx,id,userId,draft.fingerprint)
    if(prior)return {data:prior,replayed:true}
    const pubs=await currentPublications(tx)
    matchReviewed(pubs.policy,draft.policy);matchReviewed(pubs.declaration,draft.declaration)
    for(const {revisionId,snapshot} of [pubs.policy,pubs.declaration])await tx.acknowledgedPolicyRevisions.upsert({where:{revisionId},create:{revisionId,snapshot},update:{}})
    const recorded=await recordDmcaIntake(tx,draft.input,userId)
    const data=receiptShape.parse({...recorded,policy:draft.policy,declaration:draft.declaration,evidence:draft.evidence?{mimeType:draft.evidence.mimeType,sizeBytes:draft.evidence.sizeBytes,url:'/api/legal/dmca/'+recorded.reportId+'/evidence'}:null})
    await tx.dmcaFilingReceipts.create({data:{id,userId,reportId:recorded.reportId,fingerprint:draft.fingerprint,receiptJson:JSON.stringify(data),policyRevisionId:draft.policy.revisionId,declarationRevisionId:draft.declaration.revisionId,evidenceData:draft.evidence?.data}})
    return {data,replayed:false}
   })
   return json({success:true,...result},result.replayed?200:201)
  }catch(err){
   if(err instanceof FilingError)throw err
   // A concurrent process may have committed this same key while we waited.
   const prior=await recover(db,id,userId,draft.fingerprint)
   if(prior)return json({success:true,replayed:true,data:prior})
   throw err
  }
 }catch(err){return failed(err)}
}
