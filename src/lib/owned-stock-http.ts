import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {invalidateCacheKeys} from './api-cache'
import {isCheckoutBusy} from './checkout-write'
import {fileRestock,originalRestock,ownedStock,reviewRestock,StockIssue,stockHistory,stockKey} from './owned-stock-register'
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function ownedStockHttp(r:NextRequest,mode:'register'|'history'|'review'|'file'|'receipt'){
 try{
  const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const limit=checkRateLimit(r,'owned-stock-'+mode,mode==='file'?40:120,60000);if(!limit.ok)return rateLimitResponse(limit)
  const owner=a.user.id,p=r.nextUrl.searchParams
  if(mode==='register'||mode==='history')return json({success:true,data:mode==='register'?await ownedStock(owner,p):await stockHistory(owner,p)})
  if(p.size)return json({code:'INVALID_STOCK_QUERY'},400)
  const key=r.headers.get('Idempotency-Key')
  if(mode==='receipt'||mode==='file'){if(!stockKey(key))return json({code:'INVALID_STOCK_KEY'},400)
   if(mode==='receipt'){const data=await originalRestock(owner,key);return data?json({success:true,data}):json({code:'RESTOCK_ORIGINAL_NOT_FOUND'},404)}}
  const b=await r.json().catch(()=>null)
  if(mode==='review'){
   if(!b||Object.keys(b).some(k=>!['productId','variantId','quantity','reason'].includes(k)))return json({code:'INVALID_RESTOCK'},400)
   return json({success:true,data:await reviewRestock(owner,b)})
  }
  const data=await fileRestock(owner,key!,b);invalidateCacheKeys('products:list:','brands:list:','categories:tree')
  return json({success:true,data},201)
 }catch(e){if(e instanceof StockIssue)return json({code:e.code},e.status);if(isCheckoutBusy(e))return json({code:'STOCK_BUSY'},409);return json({code:'STOCK_UNAVAILABLE'},503)}
}
