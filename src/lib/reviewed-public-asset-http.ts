import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {AssetIssue,assetKey,fileAsset,originalAsset} from './reviewed-public-asset'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
export async function assetHttp(r:NextRequest,write:boolean){
 try{
  const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401)
  if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403)
  const g=checkRateLimit(r,'reviewed-catalog-asset-'+(write?'write':'original'),write?30:120,write?300000:60000);if(!g.ok)return rateLimitResponse(g)
  const key=r.headers.get('Idempotency-Key');if(r.nextUrl.searchParams.size||!assetKey(key))return json({code:'INVALID_PUBLIC_ASSET_KEY'},400)
  const data=write?await fileAsset(r,a.user.id,key):await originalAsset(a.user.id,key)
  return data?json({success:true,data},write?201:200):json({code:'PUBLIC_ASSET_ORIGINAL_NOT_FOUND'},404)
 }catch(e){if(e instanceof AssetIssue)return json({code:e.code},e.status);return json({code:'PUBLIC_ASSET_UNAVAILABLE'},503)}
}
