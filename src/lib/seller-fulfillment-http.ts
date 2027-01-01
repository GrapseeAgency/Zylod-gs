import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {stockKey,StockIssue} from './owned-stock-register'
import {isCheckoutBusy} from './checkout-write'
import {fileMilestone,fulfillmentRegister,originalMilestone,reviewMilestone} from './seller-fulfillment'
const j=(x:unknown,s=200)=>NextResponse.json(x,{status:s,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
export async function sellerFulfillmentHttp(r:NextRequest,m:'register'|'review'|'file'|'receipt'){
 try{
  const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return j({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='supplier')return j({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const lim=checkRateLimit(r,'seller-fulfillment-'+m,m==='file'?40:120,60000);if(!lim.ok)return rateLimitResponse(lim)
  const owner=a.user.id,p=r.nextUrl.searchParams
  if(m==='register')return j({success:true,data:await fulfillmentRegister(owner,p)})
  if(p.size)return j({code:'INVALID_SHIPMENT_QUERY'},400)
  const key=r.headers.get('Idempotency-Key')
  if((m==='receipt'||m==='file')&&!stockKey(key))return j({code:'INVALID_MILESTONE_KEY'},400)
  if(m==='receipt'){const data=await originalMilestone(owner,key!);return data?j({success:true,data}):j({code:'MILESTONE_ORIGINAL_NOT_FOUND'},404)}
  const b=await r.json().catch(()=>null),allowed=['shipmentId','orderId','to','note','trackingNumber',...(m==='file'?['confirmMilestone','reviewRevision']:[])]
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!allowed.includes(k)))return j({code:'INVALID_MILESTONE'},400)
  return j({success:true,data:m==='review'?await reviewMilestone(owner,b):await fileMilestone(owner,key!,b)},m==='file'?201:200)
 }catch(e){if(e instanceof StockIssue)return j({code:e.code},e.status);if(isCheckoutBusy(e))return j({code:'FULFILLMENT_BUSY'},409);return j({code:'FULFILLMENT_UNAVAILABLE'},503)}
}
