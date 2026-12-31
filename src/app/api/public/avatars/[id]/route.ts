import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {publishedAvatar} from '@/lib/reviewed-profile-avatar'
type C={params:Promise<{id:string}>}
async function serve(req:NextRequest,{params}:C,head:boolean){const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
 try{const rl=checkRateLimit(req,'public-avatar-content',240,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const {id}=await params,b=await db.$transaction(tx=>publishedAvatar(tx,id));if(!b)return new NextResponse(null,{status:404,headers})
 return new NextResponse(head?null:new Uint8Array(b),{headers:{...headers,'Content-Type':'image/jpeg','Content-Length':String(b.byteLength)}})
 }catch{return new NextResponse(null,{status:503,headers})}}
export async function GET(r:NextRequest,c:C){return serve(r,c,false)}
export async function HEAD(r:NextRequest,c:C){return serve(r,c,true)}
