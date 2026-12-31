import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
/** Driver's own assignment references only. Neither customer address/contact nor driver identity is returned. */
export async function GET(r:NextRequest){
 try{
  const auth=await authenticateRequest(r);if(!auth.authenticated||!auth.user)return json({code:'SIGN_IN_REQUIRED'},401)
  if(auth.user.userType!=='driver')return json({code:'DRIVER_ONLY'},403)
  const rl=checkRateLimit(r,'driver-assignment-book',120,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const q=r.nextUrl.searchParams,filter=q.get('view')??'current',raw=q.get('cursor'),l=q.get('limit')??'20';if(!['current','history'].includes(filter)||!/^\d{1,2}$/.test(l)||+l<1||+l>50||['view','cursor','limit'].some(k=>q.getAll(k).length>1))return json({code:'INVALID_ASSIGNMENT_PAGE'},400)
  const driver=auth.user.id,scope=JSON.stringify([driver,filter]);let anchor:{at:Date;id:string}|null=null
  if(raw!==null)try{if(raw.length>1600)throw Error();const x=JSON.parse(Buffer.from(raw,'base64url').toString()),at=new Date(x.at)
   if(x.v!==1||x.scope!==scope||at.toISOString()!==x.at||typeof x.id!=='string'||!x.id||x.id.length>160)throw Error();anchor={at,id:x.id}}
  catch{return json({code:'INVALID_ASSIGNMENT_PAGE'},400)}
  const n=+l,rows=await db.deliveryAssignments.findMany({where:{driverId:driver,...(filter==='current'?{status:'active',subOrder:{status:{notIn:['cancelled','returned','delivered']}}}:{}),...(anchor?{OR:[{assignedAt:{lt:anchor.at}},{assignedAt:anchor.at,id:{lt:anchor.id}}]}:{})},
   select:{id:true,status:true,assignedAt:true,completedAt:true,subOrder:{select:{id:true,orderId:true,status:true,order:{select:{orderNumber:true}}}}},orderBy:[{assignedAt:'desc'},{id:'desc'}],take:n+1})
  const page=rows.slice(0,n),last=page.at(-1);return json({success:true,data:{view:filter,items:page.map(({id,status,assignedAt,completedAt,subOrder:s})=>({assignmentId:id,assignmentStatus:status,assignedAt:assignedAt.toISOString(),completedAt:completedAt?.toISOString()??null,orderId:s.orderId,orderNumber:s.order.orderNumber,subOrderId:s.id,shipmentStatus:s.status})),nextCursor:rows.length>n&&last?Buffer.from(JSON.stringify({v:1,scope,at:last.assignedAt.toISOString(),id:last.id})).toString('base64url'):null}})
 }catch{return json({code:'ASSIGNMENTS_UNAVAILABLE'},503)}
}
