import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'

export type CreditCapability='score'|'limit'
/** No underwriting service is configured. Do not consult historical lines or
 * infer a score from a profile, order, on-time delivery or wallet. */
export async function creditUnavailable(req:NextRequest,capability:CreditCapability){
 const auth=await authenticateRequest(req),headers={'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}
 if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Sign in required',code:'SIGN_IN_REQUIRED'},{status:401,headers})
 const common={ownerId:auth.user.id,capability,availability:'unavailable',provider:null,source:null,asOf:null,consent:null,applicationAccepted:false,checkoutAuthorized:false}
 const data=capability==='score'?{...common,score:null,eligibility:null,repaymentHistory:null}:{...common,facility:null,approvedLimit:null,currency:null,used:null,reserved:null,available:null,terms:null,increaseRequestAccepted:false}
 return NextResponse.json({error:'Online trade credit is unavailable. No financing decision was made.',code:'CREDIT_UNAVAILABLE',data},{status:503,headers})
}
