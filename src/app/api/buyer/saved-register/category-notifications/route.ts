import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {categoryNoticeOriginal,changeNotice,PreferenceIssue} from '@/lib/category-follow-preference'
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const id=(s:unknown)=>typeof s==='string'&&!!s&&s.length<=190
async function handle(req:NextRequest,write:boolean){try{
 const a=await authenticateRequest(req);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
 const key=req.headers.get('Idempotency-Key');if(!key||!/^[A-Za-z0-9_-]{16,100}$/.test(key))return json({code:'ORIGINAL_KEY_REQUIRED'},428)
 const q=req.nextUrl.searchParams
 if(write){
  const g=checkRateLimit(req,'category-follow-preference',40,60000);if(!g.ok)return rateLimitResponse(g)
  const s=await req.json().catch(()=>null)
  if(q.size||!s||Object.keys(s).sort().join(',')!=='categoryId,expectedEnabled,itemId,ownerId,revision,value'||!id(s.ownerId)||!id(s.itemId)||!id(s.categoryId)||!Number.isSafeInteger(s.revision)||s.revision<0||typeof s.value!=='boolean'||typeof s.expectedEnabled!=='boolean'||s.value===s.expectedEnabled)return json({code:'REVIEW_CATEGORY_CHOICE'},422)
  const saved=await changeNotice(a.user.id,s,key);return json({success:true,...saved},saved.created?201:200)
 }
 const item=q.get('itemId');if(!id(item)||q.size!==1)return json({code:'EXACT_FOLLOW_REQUIRED'},400)
 return json({success:true,data:await categoryNoticeOriginal(a.user.id,item!,key)})
}catch(e){return e instanceof PreferenceIssue?json({code:e.code},e.status):json({code:'CATEGORY_SETTING_UNCONFIRMED'},503)}}
export const GET=(r:NextRequest)=>handle(r,false)
export const POST=(r:NextRequest)=>handle(r,true)
