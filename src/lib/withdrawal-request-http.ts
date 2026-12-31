import {NextRequest,NextResponse} from 'next/server'
import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
import {db} from './db'
import {authenticateRequest,requireUserType} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {resolveSupplierProfile,SUPPLIER_PROFILE_REQUIRED} from './supplier-scope'
import {reviewedWithdrawalFunds,WithdrawalFundsConflict} from './account-withdrawal-availability'
import {normalizePayoutMethod,PayoutConflict,withdrawSchema} from './payouts'
import {maskAccount} from './financial-audit'
import {broadcastToRoom} from './realtime-broadcast'
import {readReviewedWalletAmount} from './reviewed-wallet-amount'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'

type Rail='buyer'|'supplier'
const response=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}})
const valid=(key:string|null):key is string=>typeof key==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(key)
const scope=(actorId:string,rail:Rail,requestKey:string)=>({actorId_rail_requestKey:{actorId,rail,requestKey}})
const changed=()=>response({error:'This filing key belongs to different withdrawal terms.',code:'withdrawal_intent_changed'},409)
const missing=()=>response({error:'No original filing is recorded yet.',code:'withdrawal_filing_not_found'},404)
type Receipt={success:true;message:string;data:{payoutId:string;amount:number;status:string;onHoldAfter:number;availableAfter:number}}
type Store=Pick<Prisma.TransactionClient,'withdrawalRequestReceipts'>
function saved(tx:Store,actorId:string,rail:Rail,key:string){
 return tx.withdrawalRequestReceipts.findUnique({where:scope(actorId,rail,key),select:{fingerprint:true,receipt:true}})
}
async function authFor(request:NextRequest,rail:Rail){return rail==='buyer'?requireUserType(request,['buyer']):authenticateRequest(request)}
// Read by this authenticated actor, rail and unpredictable original key. No
// destination is needed or returned; archived terms do not prove a transfer.
export async function readWithdrawalRequest(request:NextRequest,rail:Rail){
 const auth=await authFor(request,rail);if(!auth.authenticated||!auth.user)return response({error:'Sign in to the original account.'},401)
 const limit=checkRateLimit(request,'read-'+rail+'-withdrawal-receipt',60,60_000);if(!limit.ok)return rateLimitResponse(limit)
 const key=request.headers.get('Idempotency-Key');if(!valid(key))return response({error:'Original filing key required.'},400)
 try{const row=await saved(db,auth.user.id,rail,key);return row?response(JSON.parse(row.receipt)):missing()}
 catch{return response({error:'The original filing could not be checked. This lookup did not file a withdrawal.'},503)}
}
export async function fileWithdrawalRequest(request:NextRequest,rail:Rail,requireKey:boolean){
 const auth=await authFor(request,rail);if(!auth.authenticated||!auth.user)return response({error:auth.error||'Authentication required'},401)
 const limit=checkRateLimit(request,rail==='buyer'?'buyer-withdraw':'wallet-withdraw',10,60_000);if(!limit.ok)return rateLimitResponse(limit)
 const actorId=auth.user.id,key=request.headers.get('Idempotency-Key')
 if((requireKey||key!==null)&&!valid(key))return response({error:'A valid withdrawal filing key is required.'},400)
 let release:(()=>void)|undefined,hash:string|undefined
 try{
  const parsed=withdrawSchema.safeParse(await readReviewedWalletAmount(request).catch(()=>null))
  if(!parsed.success)return response({error:parsed.error.issues[0]?.message||'Invalid request body'},400)
  const d=parsed.data
  hash=createHash('sha256').update(JSON.stringify([1,rail,d.amount,d.method,d.accountNumber,d.holderName,d.bankName??null])).digest('hex')
  if(key){
   release=await acquireCheckoutKey('withdrawal:'+rail+':'+actorId,key)
   const original=await saved(db,actorId,rail,key)
   if(original)return original.fingerprint===hash?response(JSON.parse(original.receipt)):changed()
  }
  const supplier=rail==='supplier'?await resolveSupplierProfile(auth.user):null
  if(rail==='supplier'&&!supplier)return response(SUPPLIER_PROFILE_REQUIRED,403)
  const result=await checkoutTransaction(!!key,async tx=>{
   if(key){const existing=await saved(tx,actorId,rail,key)
    if(existing){if(existing.fingerprint!==hash)return {state:'conflict' as const};return {state:'replay' as const,receipt:JSON.parse(existing.receipt) as Receipt}}
   }
   const wallet=await tx.wallets.findUnique({where:{userId:actorId}})
   if(!wallet)throw new PayoutConflict('No wallet found for this account',404)
   const {available,onHold}=await reviewedWithdrawalFunds(tx,actorId,wallet)
   if(d.amount>available)throw new PayoutConflict('Withdrawal exceeds available balance after existing holds',400)
   const data={amount:d.amount,method:normalizePayoutMethod(d.method),status:'pending',destination:d.method+(d.bankName?' · '+d.bankName:'')+' · '+d.accountNumber+' · '+d.holderName}
   const payout=rail==='buyer'?await tx.buyerPayouts.create({data:{...data,userId:actorId}}):await tx.sellerPayouts.create({data:{...data,supplierId:supplier!.id}})
   await tx.auditLogs.create({data:{actorId,action:rail==='buyer'?'buyer_payout_requested':'payout_requested',entityType:rail==='buyer'?'buyerPayouts':'sellerPayouts',entityId:payout.id,metadata:JSON.stringify({amount:d.amount,method:payout.method,destinationLast4:maskAccount(d.accountNumber)})}})
   const receipt:Receipt={success:true,message:'Withdrawal request for ৳'+d.amount.toLocaleString()+' submitted — an admin verifies it before any money leaves.',data:{payoutId:payout.id,amount:payout.amount,status:payout.status,onHoldAfter:(Math.round(onHold*100)+Math.round(payout.amount*100))/100,availableAfter:(Math.round(available*100)-Math.round(payout.amount*100))/100}}
   if(key)await tx.withdrawalRequestReceipts.create({data:{actorId,rail,requestKey:key,fingerprint:hash!,payoutId:payout.id,receipt:JSON.stringify(receipt)}})
   return {state:'created' as const,receipt,method:payout.method}
  })
  if(result.state==='conflict')return changed()
  if(result.state==='created'&&rail==='buyer'){
   // A failed tap must not hide the committed filing. Never repeat on replay.
   void db.users.findMany({where:{userType:'admin'},select:{id:true}}).then(admins=>Promise.allSettled(admins.map(admin=>broadcastToRoom('admin:'+admin.id,'wallet:withdrawal-requested',{payoutId:result.receipt.data.payoutId,amount:d.amount,method:result.method})))).catch(()=>{})
  }
  return response(result.receipt,result.state==='created'?201:200)
 }catch(e){
  if(key&&hash){try{const original=await saved(db,actorId,rail,key);if(original)return original.fingerprint===hash?response(JSON.parse(original.receipt)):changed()}catch{/* no inference about a failed read */}}
  if(e instanceof WithdrawalFundsConflict)return response({error:e.message,code:e.code},e.status)
  if(e instanceof PayoutConflict)return response({error:e.message},e.status)
  return response({error:key?'No filing confirmation is available. Check the original filing before sending again.':'Withdrawal request could not be confirmed.'},503)
 }finally{release?.()}
}
