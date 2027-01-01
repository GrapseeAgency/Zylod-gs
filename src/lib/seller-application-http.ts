import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {ApplicationIssue,readApplication,fileApplication,originalApplication,previewApplication,privateApplicationFile} from './seller-application'
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'},j=(v:unknown,status=200)=>NextResponse.json(v,{status,headers})
export async function sellerApplicationHttp(r:NextRequest,kind:'current'|'preview'|'file'|'receipt'|'document',id?:string){try{
 const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return j({code:'SIGN_IN_REQUIRED'},401);if(kind!=='current'&&r.nextUrl.searchParams.size)return j({code:'INVALID_APPLICATION_QUERY'},400)
 if(kind==='document'){const obj=await privateApplicationFile(a.user,id!);return new NextResponse(new Uint8Array(obj.bytes),{headers:{...headers,'Content-Type':obj.mime,'Content-Disposition':'inline'}})}
 if(!['buyer','supplier'].includes(a.user.userType))return j({code:'APPLICANT_ACCOUNT_REQUIRED'},403)
 if(kind==='current')return j({success:true,data:await readApplication(a.user.id,r.nextUrl.searchParams)})
 if(kind==='preview'){const v=await r.json().catch(()=>null);return j({success:true,data:await previewApplication(a.user.id,v)})}
 const key=r.headers.get('Idempotency-Key');if(!key||!/^[A-Za-z0-9_-]{16,100}$/.test(key))return j({code:'ORIGINAL_KEY_REQUIRED'},428)
 if(kind==='receipt')return j({success:true,data:await originalApplication(a.user.id,key)})
 const gate=checkRateLimit(r,'private-buyer-application-evidence',12,60000);if(!gate.ok)return rateLimitResponse(gate)
 return j({success:true,data:await fileApplication(a.user.id,key,r)},201)
 }catch(e){return e instanceof ApplicationIssue?j({code:e.code},e.status):j({code:'SELLER_APPLICATION_UNAVAILABLE'},503)}}
