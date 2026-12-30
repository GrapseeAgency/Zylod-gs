import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 const auth=await authenticateRequest(request)
 if(!auth.authenticated||!auth.user)return reply({error:'Sign in to see a withdrawal filing.'},401)
 const rl=checkRateLimit(request,'withdrawal-filing-detail',90,60000);if(!rl.ok)return rateLimitResponse(rl)
 const q=request.nextUrl.searchParams,rail=q.get('rail'),user=auth.user
 if(q.getAll('rail').length!==1||!['buyer','supplier'].includes(rail??''))return reply({error:'Choose a filing rail.'},400)
 if(rail==='buyer'&&user.userType!=='buyer')return reply({error:'Buyer account required.'},403)
 const {id}=await params
 try{
  const result=await db.$transaction(async tx=>{
   const select={id:true,amount:true,method:true,status:true,reference:true,destination:true,fee:true,processedAt:true,createdAt:true} as const
   const filing=rail==='buyer'?await tx.buyerPayouts.findFirst({where:{id,userId:user.id},select}):await tx.sellerPayouts.findFirst({where:{id,supplier:{userId:user.id}},select})
   if(!filing)return null
   const record=filing.status==='completed'?await tx.outboundTransferRecords.findFirst({where:{rail:rail==='buyer'?'buyer_payout':'seller_payout',ledgerEntryId:id,beneficiaryUserId:user.id},
    select:{amount:true,method:true,reference:true,settledAt:true,createdAt:true}}):null
   // No internal statement locator, operator identity, account of a sibling
   // profile or uncorroborated transfer is exposed in this claimant receipt.
   const evidence=record&&record.amount===filing.amount&&record.method===filing.method&&filing.reference&&filing.reference===record.reference
     ?{amount:record.amount,currency:'BDT',method:record.method,reference:record.reference,settledAt:record.settledAt,recordedAt:record.createdAt,basis:'operator_attested' as const}:null
   return {rail,source:'withdrawal_filing',filing:{...filing,currency:'BDT'},transferEvidence:evidence}
  })
  return result?reply({success:true,data:result}):reply({error:'Withdrawal filing not found.'},404)
 }catch{return reply({error:'Withdrawal filing is unavailable.'},503)}
}
