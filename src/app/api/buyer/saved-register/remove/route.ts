import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import type {Shelf} from '@/lib/buyer-saved-register'
import {readRemoval,removeReviewed,RemovalIssue} from '@/lib/saved-register-removal'
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const kind=(x:unknown):x is Shelf=>typeof x==='string'&&['wishlist','products','later','categories'].includes(x)
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=190
async function route(req:NextRequest,write:boolean){try{
 const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
 const k=req.headers.get('Idempotency-Key');if(!k||!/^[A-Za-z0-9_-]{16,100}$/.test(k))return json({code:'ORIGINAL_KEY_REQUIRED'},428)
 const q=req.nextUrl.searchParams
 if(write){
  const limit=checkRateLimit(req,'saved-register-removal',40,60000);if(!limit.ok)return rateLimitResponse(limit)
  if(q.size)return json({code:'INVALID_SELECTION'},400)
  const s=await req.json().catch(()=>null)
  if(!s||Object.keys(s).sort().join(',')!=='itemId,kind,ownerId,review'||!id(s.ownerId)||!id(s.itemId)||!kind(s.kind)||typeof s.review!=='string'||!/^[a-f0-9]{64}$/.test(s.review))return json({code:'REVIEW_SAVED_ROW'},422)
  const out=await removeReviewed(a.user.id,s,k);return json({success:true,...out},out.created?201:200)
 }
 const shelf=q.get('kind'),item=q.get('itemId');if(q.size!==2||!kind(shelf)||!id(item))return json({code:'EXACT_SELECTION_REQUIRED'},400)
 return json({success:true,data:await readRemoval(a.user.id,shelf,item,k)})
}catch(e){return e instanceof RemovalIssue?json({code:e.code},e.status):json({code:'REMOVAL_OUTCOME_UNCONFIRMED'},503)}}
export const GET=(r:NextRequest)=>route(r,false)
export const POST=(r:NextRequest)=>route(r,true)
