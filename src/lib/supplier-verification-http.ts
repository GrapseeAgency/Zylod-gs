import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {fileDocument,originalDocument,verificationRegister,EvidenceIssue} from './supplier-verification-register'
const json=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}})
export async function verificationHttp(r:NextRequest,op:'register'|'file'|'receipt'){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({code:'SIGN_IN_REQUIRED'},401);if(a.user.userType!=='supplier')return json({code:'SUPPLIER_ROLE_REQUIRED'},403)
 if(op==='register')return json({success:true,data:await verificationRegister(a.user.id,r.nextUrl.searchParams)})
 const k=r.headers.get('Idempotency-Key');if(r.nextUrl.searchParams.size||!k||!/^[A-Za-z0-9_-]{16,100}$/.test(k))return json({code:'ORIGINAL_KEY_REQUIRED'},428)
 if(op==='receipt')return json({success:true,data:await originalDocument(a.user.id,k)})
 const gate=checkRateLimit(r,'reviewed-private-seller-document',20,60000);if(!gate.ok)return rateLimitResponse(gate);return json({success:true,data:await fileDocument(a.user.id,k,r)},201)
 }catch(e){return e instanceof EvidenceIssue?json({code:e.code},e.status):json({code:'SUPPLIER_VERIFICATION_UNAVAILABLE'},503)}}
