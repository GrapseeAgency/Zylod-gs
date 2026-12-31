import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {profileEvidence} from '@/lib/profile-verification-evidence'
const json=(body:unknown,s=200)=>NextResponse.json(body,{status:s,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest){try{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({error:'Sign in required'},401)
 const rl=checkRateLimit(r,'profile-verification-read',120,60_000);if(!rl.ok)return rateLimitResponse(rl)
 if(r.nextUrl.searchParams.size)return json({error:'This view is for your own account.'},400)
 const owner=a.user.id,data=await db.$transaction(tx=>profileEvidence(tx,owner));return data?json({success:true,data}):json({error:'Account not found'},404)
}catch{return json({error:'Account verification records are unavailable.'},503)}}
