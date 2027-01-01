import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {collectionWindow,collectionReceipt,parseChange,fileCollection,CurationError} from '@/lib/owner-collection-register'
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
async function handle(req:NextRequest,write:boolean){
 try{const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
  const q=req.nextUrl.searchParams,key=req.headers.get('Idempotency-Key');if((write||key!==null)&&(!key||!/^[A-Za-z0-9_-]{16,100}$/.test(key)))return json({code:'ORIGINAL_KEY_REQUIRED'},428)
  if(key&&q.size)return json({code:'ORIGINAL_KEY_ONLY'},400)
  if(!write)return json({success:true,data:key?await collectionReceipt(a.user.id,key):await collectionWindow(a.user.id,q)})
  const gate=checkRateLimit(req,'owned-collection-change',45,60000);if(!gate.ok)return rateLimitResponse(gate)
  const result=await fileCollection(a.user.id,parseChange(await req.json().catch(()=>null)),key!);return json({success:true,...result},result.created?201:200)
 }catch(e){return e instanceof CurationError?json({code:e.code},e.status):json({code:'COLLECTION_OUTCOME_UNCONFIRMED'},503)}
}
export const GET=(r:NextRequest)=>handle(r,false)
export const POST=(r:NextRequest)=>handle(r,true)
