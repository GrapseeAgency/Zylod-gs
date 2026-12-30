import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {withdrawalFilingWindow,WithdrawalArchiveError} from '@/lib/withdrawal-filing-archive'

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
/** Requests, including pending ones. Never a fabricated cash ledger entry. */
export async function GET(request:NextRequest){
 const auth=await authenticateRequest(request)
 if(!auth.authenticated||!auth.user)return reply({error:'Sign in to see withdrawal requests.'},401)
 const rl=checkRateLimit(request,'withdrawal-filing-archive',90,60000);if(!rl.ok)return rateLimitResponse(rl)
 const search=request.nextUrl.searchParams,rail=search.get('rail'),user=auth.user
 if(rail!=='buyer'&&rail!=='supplier')return reply({error:'Choose the buyer or supplier filing archive.'},400)
 if(rail==='buyer'&&user.userType!=='buyer')return reply({error:'Buyer account required.'},403)
 try{
  const profile=await db.supplierProfiles.findUnique({where:{userId:user.id},select:{id:true}})
  if(rail==='supplier'&&!profile)return reply({error:'Supplier profile required.'},403)
  const data=await db.$transaction(tx=>withdrawalFilingWindow(tx,user.id,rail,profile?.id??null,search))
  return reply({success:true,data:{...data,availableRails:[...(user.userType==='buyer'?['buyer']:[]),...(profile?['supplier']:[])]}})
 }catch(err){if(err instanceof WithdrawalArchiveError)return reply({error:err.message,code:'invalid_withdrawal_page'},400);return reply({error:'Withdrawal archive unavailable.'},503)}
}
