import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {goodsFile,goodsRead,goodsKey,parseGoods,resolveGoods,GoodsProblem} from '@/lib/buyer-goods-receipt'
type C={params:Promise<{id:string}>}
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
async function buyer(req:NextRequest){const a=await authenticateRequest(req)
 if(!a.authenticated||!a.user)throw new GoodsProblem(401,'SIGN_IN_REQUIRED')
 if(a.user.userType!=='buyer')throw new GoodsProblem(403,'BUYER_ACCOUNT_REQUIRED')
 return a.user.id}
function error(e:unknown){return e instanceof GoodsProblem?reply({error:e.code,code:e.code},e.status):reply({error:'Could not confirm the original physical count. Read the original reference before acting.',code:'GOODS_RECEIPT_UNAVAILABLE'},503)}
export async function GET(req:NextRequest,{params}:C){try{
 const who=await buyer(req),{id}=await params,rl=checkRateLimit(req,'goods-receipt-read',140,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const k=goodsKey(req.headers.get('Idempotency-Key'),false),q=req.nextUrl.searchParams,sub=q.getAll('subOrderId'),v=q.getAll('sequence')
 if(sub.length!==1||v.length>1||v.length&&(!/^[1-9]\d{0,8}$/.test(v[0])||k))throw new GoodsProblem(400,'INVALID_GOODS_RECEIPT_QUERY')
 return reply({success:true,data:await db.$transaction(tx=>goodsRead(tx,who,id,sub[0],k,v.length?Number(v[0]):undefined))})
}catch(e){return error(e)}}
export async function POST(req:NextRequest,{params}:C){try{
 const who=await buyer(req),{id}=await params,key=goodsKey(req.headers.get('Idempotency-Key'),true)!,rl=checkRateLimit(req,'goods-receipt-file',25,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const v=parseGoods(await req.json().catch(()=>null))
 let result
 try{result=await checkoutTransaction(true,tx=>goodsFile(tx,who,id,key,v))}
 catch(e){
  if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
  // Never repeat a writer after an ambiguous commit. Same-key original or explicit review.
  result=await db.$transaction(tx=>resolveGoods(tx,who,id,key,v))
  if(!result)throw new GoodsProblem(409,'GOODS_RECEIPT_REVIEW_CHANGED')
 }
 return reply({success:true,...result},result.created?201:200)
}catch(e){return error(e)}}
