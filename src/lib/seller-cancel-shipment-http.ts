import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {stockKey,StockIssue} from './owned-stock-register'
import {isCheckoutBusy} from './checkout-write'
import {fileSellerCancel,reviewSellerCancel,originalSellerCancel} from './seller-cancel-shipment'
const j=(x:unknown,s=200)=>NextResponse.json(x,{status:s,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
export async function sellerCancelHttp(r:NextRequest,m:'review'|'file'|'receipt'){
 try{
  const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return j({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='supplier')return j({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const lim=checkRateLimit(r,'seller-cancel-'+m,m==='file'?40:120,60000);if(!lim.ok)return rateLimitResponse(lim)
  const owner=a.user.id,p=r.nextUrl.searchParams
  if(p.size)return j({code:'INVALID_SHIPMENT_QUERY'},400)
  const key=r.headers.get('Idempotency-Key')
  if((m==='receipt'||m==='file')&&!stockKey(key))return j({code:'INVALID_CANCELLATION_KEY'},400)
  if(m==='receipt'){const data=await originalSellerCancel(owner,key!);return data?j({success:true,data}):j({code:'CANCELLATION_ORIGINAL_NOT_FOUND'},404)}
  const b=await r.json().catch(()=>null),allowed=['shipmentId','orderId','reason',...(m==='file'?['confirmCancel','reviewRevision']:[])]
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!allowed.includes(k)))return j({code:'INVALID_CANCELLATION'},400)
  return j({success:true,data:m==='review'?await reviewSellerCancel(owner,b):await fileSellerCancel(owner,key!,b)},m==='file'?201:200)
 }catch(e){if(e instanceof StockIssue)return j({code:e.code},e.status);if(isCheckoutBusy(e))return j({code:'CANCELLATION_BUSY'},409);return j({code:'CANCELLATION_UNAVAILABLE'},503)}
}
