import {hasVerifiedContact} from '@/lib/account-contact-evidence'
import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {ORDINARY_CHECKOUT_METHODS} from '@/lib/ordinary-checkout-methods'
import {accountWithdrawalHolds} from '@/lib/account-wallet-holds'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'

export const dynamic='force-dynamic'
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const hasText=(value:string|undefined)=>Boolean(value?.trim())
const poisha=(v:number)=>Number.isFinite(v)&&v>=0&&Number.isSafeInteger(Math.round(v*100))&&Math.abs(v*100-Math.round(v*100))<1e-6
const types=new Set(['bKash','Nagad','Upay','Rocket','bank','credit','debit','card'])
type PageKey={owner:string,id:string,v:1}
function parseKey(raw:string|null):PageKey|null{
 if(raw===null)return null
 if(raw.length>512||!/^[-_A-Za-z0-9]+$/.test(raw))throw Error('cursor')
 const value=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
 if(!value||typeof value.id!=='string'||!value.id||value.id.length>128||value.v!==1||typeof value.owner!=='string'||!value.owner||value.owner.length>128)throw Error('cursor')
 return value
}
/** A read-only preflight, not a payment, saved-credential authorization, checkout
 * price, merchant destination, or guarantee that an order will be accepted. */
export async function GET(request:NextRequest){
 const a=await authenticateRequest(request)
 if(!a.authenticated||!a.user)return reply({error:'Sign in to review payment options.'},401)
 if(!['buyer','supplier','admin'].includes(a.user.userType))return reply({error:'This account cannot review its saved methods.'},403)
 const rate=checkRateLimit(request,'read-ordinary-payment-options',90,60_000);if(!rate.ok)return rateLimitResponse(rate)
 const q=request.nextUrl.searchParams
 if(q.getAll('view').length>1||q.getAll('after').length>1||q.getAll('limit').length>1)return reply({error:'Invalid selection.'},400)
 const view=q.get('view')||'checkout',limit=Number(q.get('limit')??24)
 if(!['checkout','saved'].includes(view)||!Number.isInteger(limit)||limit<1||limit>50||view!=='saved'&&(q.has('after')||q.has('limit')))return reply({error:'Invalid payment view.'},400)
 let before:PageKey|null;try{before=parseKey(q.get('after'))}catch{return reply({error:'Invalid saved-record cursor.'},400)}
 const user=a.user
 if(before&&before.owner!==user.id)return reply({error:'This page belongs to another addressable list.'},409)
 try{
  if(view==='saved'){
   const rows=await db.paymentMethods.findMany({where:{userId:user.id,...(before?{id:{lt:before.id}}:{})},
    orderBy:{id:'desc'},take:limit+1,select:{id:true,type:true,accountNumber:true,isDefault:true}})
   const visible=rows.slice(0,limit),last=visible.at(-1)
   const items=visible.map(row=>({id:row.id,type:types.has(row.type)?row.type:'other',lastFour:/^[0-9]{4}$/.test(row.accountNumber?.slice(-4)||'')?row.accountNumber!.slice(-4):null,
    defaultReference:row.isDefault,verification:'not_recorded'}))
   return reply({success:true,data:{ownerId:user.id,items,nextCursor:rows.length>limit&&last?Buffer.from(JSON.stringify({v:1,owner:user.id,id:last.id})).toString('base64url'):null,
    setup:{available:false,reason:'approved_tokenized_setup_not_configured'}}})
  }
  if(user.userType!=='buyer')return reply({error:'Ordinary checkout requires a buyer account.'},403)
  const wallet=await db.$transaction(async tx=>{
   const row=await tx.wallets.findUnique({where:{userId:user.id},select:{balance:true,currency:true}})
   if(!row)return {state:'not_opened',currency:null,available:null}
   if(row.currency!=='BDT'||!poisha(row.balance))return {state:'incompatible',currency:row.currency,available:null}
   const {totalHeld:held}=await accountWithdrawalHolds(tx,user.id)
   if(held===null||!poisha(held))return {state:'unavailable',currency:row.currency,available:null}
   return {state:'recorded',currency:row.currency,available:Math.max(0,Math.round(row.balance*100)-Math.round(held*100))/100}
  })
  return reply({success:true,data:{ownerId:user.id,methods:ORDINARY_CHECKOUT_METHODS,wallet,
   manual:{bank:hasText(process.env.PAYMENT_BANK_ACCOUNT)&&hasText(process.env.PAYMENT_BANK_NAME),bKash:hasText(process.env.PAYMENT_BKASH_MERCHANT),Nagad:hasText(process.env.PAYMENT_NAGAD_MERCHANT)},
   codEligible:hasVerifiedContact(user),
   setup:{available:false,reason:'approved_tokenized_setup_not_configured'}}})
 }catch{return reply({error:'Payment option records are currently unavailable.'},503)}
}
