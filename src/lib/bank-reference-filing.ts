import {NextRequest,NextResponse} from 'next/server'
import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
import {db} from './db'
import {authenticateRequest} from './auth'
import {checkRateLimit, rateLimitResponse} from './rate-limit'
import {bankReference,parseBankReference} from './saved-bank-reference'
import {maskAccount} from './financial-audit'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'

type Draft=NonNullable<ReturnType<typeof parseBankReference>>
type Store=Pick<Prisma.TransactionClient,'bankReferenceFilingReceipts'>
const reply=(o:unknown,status=200)=>NextResponse.json(o,{status,headers:{'Cache-Control':'private, no-store'}})
const keyValid=(k:string|null):k is string=>typeof k==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(k)
const conflict=()=>reply({error:'These terms do not match the original bank reference filing.',code:'BANK_REFERENCE_INTENT_CHANGED'},409)
const read=(tx:Store,actorId:string,requestKey:string)=>tx.bankReferenceFilingReceipts.findUnique({where:{actorId_requestKey:{actorId,requestKey}},select:{fingerprint:true,receipt:true}})
async function saveCurrent(tx:Prisma.TransactionClient,userId:string,d:Draft){
 const reference={userId,type:'bank',label:d.bankName,accountNumber:d.accountNumber,holderName:d.accountHolderName,cardNetwork:d.branchName||null,expiry:d.routingNumber||null}
 const existing=await tx.paymentMethods.findFirst({where:reference,orderBy:[{createdAt:'asc'},{id:'asc'}]})
 // Matching records keep their later preference. Preference is a separate action.
 if(existing)return {row:existing,created:false}
 if(d.isDefault)await tx.paymentMethods.updateMany({where:{userId,type:'bank',isDefault:true},data:{isDefault:false}})
 const row=await tx.paymentMethods.create({data:{...reference,isDefault:d.isDefault}})
 await tx.auditLogs.create({data:{actorId:userId,action:'financial_method_added',entityType:'paymentMethods',entityId:row.id,metadata:JSON.stringify({method:'bank',bankName:row.label,accountMasked:maskAccount(row.accountNumber),isDefault:row.isDefault})}})
 return {row,created:true}
}
export async function originalBankReference(request:NextRequest){
 const auth=await authenticateRequest(request);if(!auth.authenticated||!auth.user)return reply({error:'Authentication required'},401)
 const rl=checkRateLimit(request,'read-bank-reference-filing',60,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const key=request.headers.get('Idempotency-Key');if(!keyValid(key))return reply({error:'The original filing key is required.'},400)
 try{const row=await read(db,auth.user.id,key)
  return row?reply(JSON.parse(row.receipt)):reply({error:'No bank-reference filing is recorded under this key yet.',code:'BANK_REFERENCE_FILING_NOT_FOUND'},404)
 }catch{return reply({error:'The filing could not be read. This check did not save a bank reference.'},503)}
}
export async function fileBankReference(request:NextRequest,requireKey:boolean){
 const auth=await authenticateRequest(request);if(!auth.authenticated||!auth.user)return reply({error:'Authentication required'},401)
 const rl=checkRateLimit(request,'banks-create',10,60_000);if(!rl.ok)return rateLimitResponse(rl)
 const actor=auth.user.id,key=request.headers.get('Idempotency-Key')
 if((key!==null||requireKey)&&!keyValid(key))return reply({error:'A valid original filing key is required.'},400)
 let release:(()=>void)|undefined,hash:string|undefined
 try{
  const d=parseBankReference(await request.json().catch(()=>null))
  if(!d)return reply({error:'Enter the bank, account number and holder name. Check the reference fields.'},400)
  if(key){
   hash=createHash('sha256').update(JSON.stringify([1,d.bankName,d.accountNumber,d.accountHolderName,d.branchName,d.routingNumber,d.isDefault])).digest('hex')
   release=await acquireCheckoutKey('bank-reference:'+actor,key)
   const prior=await read(db,actor,key);if(prior)return prior.fingerprint===hash?reply(JSON.parse(prior.receipt)):conflict()
  }
  const result=await checkoutTransaction(!!key,async tx=>{
   if(key){const prior=await read(tx,actor,key);if(prior)return prior.fingerprint===hash?{status:200,body:JSON.parse(prior.receipt)}:{status:409,body:null}}
   const {row,created}=await saveCurrent(tx,actor,d),current=bankReference(row)
   const message=created?'Bank reference saved. No bank verification or transfer was performed.':'Matching saved reference found. Its preference was unchanged.'
   if(!key)return {status:created?201:200,body:{success:true,message,created,data:current}}
   // The saved method is the only place for a full destination. A durable
   // filing purposely omits holder, branch and routing details, even for its owner.
   const filedAt=new Date()
   const receipt={success:true,created,data:{id:row.id,bankName:current.bankName,last4:current.last4,accountNumber:current.accountNumber,
    preferredAtFiling:current.isDefault,createdAt:current.createdAt,filedAt:filedAt.toISOString(),
    verified:false,verification:'not_recorded',settlementAuthorized:false,usableForCheckout:false}}
   await tx.bankReferenceFilingReceipts.create({data:{actorId:actor,requestKey:key,fingerprint:hash!,receipt:JSON.stringify(receipt),filedAt}})
   return {status:201,body:receipt}
  })
  return result.status===409?conflict():reply(result.body,result.status)
 }catch{
  if(key&&hash){try{const prior=await read(db,actor,key);if(prior)return prior.fingerprint===hash?reply(JSON.parse(prior.receipt)):conflict()}catch{/* ambiguous; do not save or retry */}}
  return reply({error:'No filing acknowledgement is available. Check the original filing before saving again.'},503)
 }finally{release?.()}
}
