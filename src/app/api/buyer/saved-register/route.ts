import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {savedRegister,ShelfInput} from '@/lib/buyer-saved-register'
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function GET(r:NextRequest){
 const auth=await authenticateRequest(r);if(!auth.authenticated||!auth.user)return json({code:'SIGN_IN_REQUIRED'},401)
 try{const data=await savedRegister(auth.user.id,r.nextUrl.searchParams);return data?json({success:true,data}):json({code:'SAVED_RECORD_NOT_FOUND'},404)}
 catch(e){return e instanceof ShelfInput?json({code:'INVALID_SAVED_SELECTION'},400):json({code:'SAVED_REGISTER_UNAVAILABLE'},503)}
}
