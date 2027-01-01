import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {reviewHistory,clearHistory,HistoryIssue,type HistorySelection} from '@/lib/private-history-removal'
const json=(b:unknown,status=200)=>NextResponse.json(b,{status,headers:{'Cache-Control':'private, no-store'}})
function selection(kind:unknown,scope:unknown,itemId:unknown):HistorySelection{
 if((kind!=='search'&&kind!=='viewed')||(scope!=='one'&&scope!=='all')||(scope==='one'&&(typeof itemId!=='string'||!itemId||itemId.length>190))||(scope==='all'&&itemId!==null))throw new HistoryIssue(400,'EXACT_HISTORY_SELECTION_REQUIRED')
 return {kind,scope,itemId:itemId as string|null}
}
async function handle(req:NextRequest,write:boolean){try{
 const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
 const key=req.headers.get('Idempotency-Key');if((key!==null||write)&&(!key||!/^[A-Za-z0-9_-]{16,100}$/.test(key)))throw new HistoryIssue(428,'ORIGINAL_KEY_REQUIRED')
 const q=req.nextUrl.searchParams
 if(!write){if([...q.keys()].some(k=>!['kind','scope','itemId'].includes(k)||q.getAll(k).length!==1))throw new HistoryIssue(400,'EXACT_HISTORY_SELECTION_REQUIRED');const s=selection(q.get('kind'),q.get('scope'),q.get('itemId'));return json({success:true,data:await reviewHistory(a.user.id,s,key)})}
 const limit=checkRateLimit(req,'private-history-clear',30,60000);if(!limit.ok)return rateLimitResponse(limit)
 const b=await req.json().catch(()=>null);if(q.size||!b||Object.keys(b).sort().join(',')!=='itemId,kind,ownerId,reviewKey,scope'||typeof b.ownerId!=='string'||typeof b.reviewKey!=='string'||!/^[a-f0-9]{64}$/.test(b.reviewKey))throw new HistoryIssue(422,'REVIEW_HISTORY_FIRST')
 const s=selection(b.kind,b.scope,b.itemId),out=await clearHistory(a.user.id,{...s,ownerId:b.ownerId,reviewKey:b.reviewKey},key!)
 return json({success:true,...out},out.created?201:200)
}catch(e){return e instanceof HistoryIssue?json({code:e.code},e.status):json({code:'HISTORY_OUTCOME_UNCONFIRMED'},503)}}
export const GET=(r:NextRequest)=>handle(r,false)
export const POST=(r:NextRequest)=>handle(r,true)
