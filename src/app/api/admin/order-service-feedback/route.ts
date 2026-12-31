import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
export async function GET(req:NextRequest){
 const res=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
 const auth=await authenticateRequest(req);if(!auth.authenticated||!auth.user)return res({error:'Sign in required'},401)
 if(auth.user.userType!=='admin')return res({error:'Moderator access required'},403)
 const rl=checkRateLimit(req,'admin-private-service-feedback',100,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const status=req.nextUrl.searchParams.get('status')??'pending',raw=req.nextUrl.searchParams.get('cursor')
 if(!['pending','reviewed','dismissed'].includes(status))return res({error:'Invalid moderation status'},400)
 let before:{at:Date;id:string}|null=null
 if(raw){try{if(raw.length>700)throw Error();const c=JSON.parse(Buffer.from(raw,'base64url').toString('utf8')),at=new Date(c.at)
  if(c.v!==1||c.status!==status||typeof c.id!=='string'||!c.id||c.id.length>160||c.at!==at.toISOString())throw Error()
  before={at,id:c.id}}catch{return res({error:'Invalid page'},400)}}
 const rows=await db.orderServiceFeedback.findMany({where:{moderationStatus:status,...(before?{OR:[{submittedAt:{lt:before.at}},{submittedAt:before.at,id:{lt:before.id}}]}:{})},
  orderBy:[{submittedAt:'desc'},{id:'desc'}],take:26,select:{id:true,orderId:true,subOrderId:true,supplierId:true,deliveryRating:true,supplierRating:true,productQualityRating:true,comment:true,submittedAt:true,moderationStatus:true,moderatedAt:true}})
 const items=rows.slice(0,25),last=items.at(-1)
 return res({success:true,data:items,nextCursor:rows.length>25&&last?Buffer.from(JSON.stringify({v:1,status,at:last.submittedAt.toISOString(),id:last.id})).toString('base64url'):null})
}
