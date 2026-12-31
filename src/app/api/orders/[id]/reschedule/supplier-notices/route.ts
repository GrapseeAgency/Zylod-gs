import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ONLY'},403)
  const rl=checkRateLimit(r,'supplier-date-notice',120,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const {id}=await params,user=a.user.id,scope=JSON.stringify([user,id]),q=r.nextUrl.searchParams,raw=q.get('cursor');if(q.getAll('cursor').length>1)return json({code:'INVALID_NOTICE_CURSOR'},400)
  let at:{time:Date;id:string}|null=null
  if(raw!==null)try{if(raw.length>1600)throw Error();const c=JSON.parse(Buffer.from(raw,'base64url').toString()),date=new Date(c.time);if(c.v!==1||c.scope!==scope||date.toISOString()!==c.time||typeof c.id!=='string'||!c.id||c.id.length>160)throw Error();at={time:date,id:c.id}}catch{return json({code:'INVALID_NOTICE_CURSOR'},400)}
  const profile=await db.supplierProfiles.findUnique({where:{userId:user},select:{id:true}}),owns=profile&&await db.subOrders.findFirst({where:{orderId:id,supplierId:profile.id},select:{id:true}});if(!owns)return json({code:'ORDER_NOT_FOUND'},404)
  const rows=await db.rescheduleSupplierRecipients.findMany({where:{supplierUserId:user,filing:{orderId:id},...(at?{OR:[{filedAt:{lt:at.time}},{filedAt:at.time,requestId:{lt:at.id}}]}:{})},select:{requestId:true,filedAt:true,filing:{select:{requestedCalendarDate:true,window:true,instructions:true}}},orderBy:[{filedAt:'desc'},{requestId:'desc'}],take:21})
  const page=rows.slice(0,20),last=page.at(-1)
  return json({success:true,data:{orderId:id,items:page.map(x=>({requestId:x.requestId,filedAt:x.filedAt.toISOString(),...x.filing,source:'buyer_preference_at_filing',appointmentBooked:false})),nextCursor:rows.length>20&&last?Buffer.from(JSON.stringify({v:1,scope,time:last.filedAt.toISOString(),id:last.requestId})).toString('base64url'):null}})
 }catch{return json({code:'SUPPLIER_DATE_NOTICES_UNAVAILABLE'},503)}
}
