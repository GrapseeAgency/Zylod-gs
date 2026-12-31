import {createHash} from 'node:crypto'
import {Prisma,type walletFundingFilings} from '@prisma/client'
import {z} from 'zod'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {hasVerifiedContact} from './account-contact-evidence'
import {readReviewedWalletAmount} from './reviewed-wallet-amount'
import {exactPurchaseQuantity} from './purchase-quantity'
type Tx=Prisma.TransactionClient
const providers={bKash:'bkash',Nagad:'nagad',Rocket:'rocket',Upay:'upay',bank_transfer:'bank_transfer'} as const
const methods=['bKash','Nagad','Rocket','Upay','bank_transfer'] as const
const effects={filingOnly:true,paymentInitiated:false,providerVerified:false,walletCredited:false,beneficiaryConfirmed:false,externalFee:null,externalFeeVerified:false} as const
export class FundingProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
type Actor={id:string;role:string}
const owner=(a:Actor)=>({userId:a.id})
const where=(id:string,key:string)=>({userId_requestKey:{userId:id,requestKey:key}})
const mask=(s:string):string=>s.length>4?'••••'+s.slice(-4):'••••'
const receipt=(r:walletFundingFilings)=>({id:r.id,ownerId:r.userId,topupId:r.topupId,amount:r.amount,currency:r.currency,method:r.method,reportedReferenceMasked:r.referenceSuffix,statusAtFiling:'pending' as const,source:'owner_reported_wallet_funding' as const,filedAt:r.filedAt.toISOString(),effects})
async function ability(tx:Tx,a:Actor){const u=await tx.users.findUnique({where:{id:a.id},select:{email:true,phone:true,isEmailVerified:true,isPhoneVerified:true,userType:true}}),w=await tx.wallets.findUnique({where:{userId:a.id},select:{currency:true,balance:true}})
 const role=u?.userType,contact=hasVerifiedContact(u),exact=!w||Number.isSafeInteger(Math.round(w.balance*100))&&w.balance>=0&&Math.abs(w.balance-Math.round(w.balance*100)/100)<=1e-8
 const code=role!=='buyer'&&role!=='supplier'?'role_not_supported':!contact?'verified_contact_required':w&&w.currency!=='BDT'?'wallet_currency_unsupported':!exact?'wallet_balance_requires_review':null
 return {ownerId:a.id,role,available:!code,reason:code,source:'report_existing_transfer',currency:'BDT',minimum:10,maximum:100000,methods,hostedPayment:{available:false,reason:'no_reviewed_beneficiary_or_fee_quote'},effects}}
export const fundingView=(a:Actor)=>db.$transaction(tx=>ability(tx,a))
export async function fundingOriginal(a:Actor,k:string){const r=await db.walletFundingFilings.findUnique({where:where(a.id,k)});if(!r)throw new FundingProblem(404,'FUNDING_ORIGINAL_NOT_FOUND');return receipt(r)}
const filing=z.object({ownerId:z.string().min(1).max(180),method:z.enum(methods),amount:z.preprocess(v=>exactPurchaseQuantity(v),z.number().min(10).max(100000)),transactionReference:z.string().trim().regex(/^[A-Za-z0-9_-]{6,64}$/),confirmAlreadyTransferred:z.literal(true)}).strict()
export async function fund(a:Actor,key:string,r:Request){
 if(await db.walletFundingFilings.findUnique({where:where(a.id,key),select:{id:true}}))throw new FundingProblem(409,'FUNDING_READ_ORIGINAL')
 let raw:unknown;try{raw=await readReviewedWalletAmount(r)}catch{throw new FundingProblem(422,'FUNDING_REVIEW_REQUIRED')}const c=filing.safeParse(raw);if(!c.success)throw new FundingProblem(422,'FUNDING_REVIEW_REQUIRED');const i=c.data
 if(i.ownerId!==a.id)throw new FundingProblem(409,'ACCOUNT_CHANGED')
 try{return await checkoutTransaction(true,async tx=>{
  if(await tx.walletFundingFilings.findUnique({where:where(a.id,key),select:{id:true}}))throw new FundingProblem(409,'FUNDING_READ_ORIGINAL')
  const v=await ability(tx,a);if(!v.available)throw new FundingProblem(v.reason==='verified_contact_required'||v.reason==='role_not_supported'?403:409,v.reason!)
  if(await tx.walletTopups.findUnique({where:{reference:i.transactionReference},select:{id:true}}))throw new FundingProblem(409,'FUNDING_REFERENCE_ALREADY_RECORDED')
  const now=new Date(),p=await tx.walletTopups.create({data:{userId:a.id,provider:providers[i.method],reference:i.transactionReference,amount:i.amount,currency:'BDT',status:'pending',createdAt:now,claimDetails:{method:i.method,submittedAt:now.toISOString()}}})
  const o=await tx.walletFundingFilings.create({data:{userId:a.id,requestKey:key,topupId:p.id,method:i.method,amount:i.amount,currency:'BDT',referenceSuffix:mask(i.transactionReference),filedAt:now}})
  await tx.auditLogs.create({data:{actorId:a.id,action:'wallet_topup_claimed',entityType:'walletTopups',entityId:p.id,metadata:JSON.stringify({source:'owner_reported_wallet_funding',receiptId:o.id,amount:i.amount,currency:'BDT',provider:p.provider,status:'pending',walletCredited:false})}})
  return receipt(o)
 })}catch(e){if(e instanceof FundingProblem)throw e;if(await db.walletFundingFilings.findUnique({where:where(a.id,key),select:{id:true}}))throw new FundingProblem(409,'FUNDING_READ_ORIGINAL');if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new FundingProblem(409,'FUNDING_REFERENCE_ALREADY_RECORDED');if(isCheckoutBusy(e))throw new FundingProblem(503,'FUNDING_READ_BEFORE_RETRY');throw e}
}
const countable=['pending','credited','rejected','failed','cancelled'] as const
const fields={id:true,provider:true,reference:true,amount:true,currency:true,status:true,createdAt:true,creditedAt:true,sessionId:true,gatewayTrxId:true} as const
type Item=Prisma.walletTopupsGetPayload<{select:typeof fields}>
function basis(i:Item){return {id:i.id,source:i.sessionId?'hosted_session_record' as const:'funding_record' as const,provider:i.provider,reportedReferenceMasked:mask(i.reference),amount:i.amount,currency:i.currency||null,status:i.status,submittedAt:i.createdAt.toISOString(),creditedAt:i.creditedAt?.toISOString()??null}}
async function actualCredit(tx:Tx,a:Actor,i:Item){
 if(i.status!=='credited'||!i.currency||!Number.isSafeInteger(Math.round(i.amount*100))||i.amount<=0||Math.abs(Math.round(i.amount*100)/100-i.amount)>1e-8)return null
 const refs=[i.id,...(i.sessionId&&i.gatewayTrxId?[i.gatewayTrxId]:[])],rows=await tx.walletTransactions.findMany({where:{wallet:{userId:a.id},type:'deposit',amount:i.amount,postingCurrency:i.currency,relatedEntityId:{in:refs}},select:{id:true,amount:true,postingCurrency:true,relatedEntityId:true,createdAt:true},take:2})
 if(rows.length!==1||!rows[0].relatedEntityId)return null
 const row=rows[0],ref=row.relatedEntityId!,matches=await tx.walletTopups.findMany({where:{userId:a.id,amount:i.amount,currency:i.currency,status:'credited',OR:[{id:ref},{sessionId:{not:null},gatewayTrxId:ref}]},select:{id:true},take:2})
 return matches.length===1&&matches[0].id===i.id?{ledgerEntryId:row.id,currency:row.postingCurrency,amount:row.amount,postedAt:row.createdAt.toISOString(),source:'matched_wallet_posting'}:null
}
export async function fundingDetail(a:Actor,id:string){return db.$transaction(async tx=>{const r=await tx.walletTopups.findFirst({where:{id,...owner(a)},select:fields});if(!r)throw new FundingProblem(404,'FUNDING_RECORD_NOT_FOUND')
 const filing=await tx.walletFundingFilings.findUnique({where:{topupId:id}});return {ownerId:a.id,record:basis(r),original:filing&&filing.userId===a.id?receipt(filing):null,postedCredit:await actualCredit(tx,a,r),externalSettlementVerified:false}})}
export async function fundingArchive(a:Actor,q:URLSearchParams){const status=q.get('status')??'all',raw=q.get('limit')??'20',c=q.get('cursor'),bad=()=>new FundingProblem(400,'INVALID_FUNDING_ARCHIVE_PAGE')
 if([...q.keys()].some(k=>!['status','limit','cursor'].includes(k)||q.getAll(k).length!==1)||!/^\d{1,2}$/.test(raw)||+raw<1||+raw>50||status!=='all'&&!countable.some(x=>x===status))throw bad()
 const scope=createHash('sha256').update(JSON.stringify(['funding',a.id,status])).digest('hex');let anchor:{dt:Date;id:string}|null=null
 if(c!==null){if(c.length>800||!/^[A-Za-z0-9_-]+$/.test(c))throw bad();try{const t=JSON.parse(Buffer.from(c,'base64url').toString()),dt=new Date(t.at);if(t.s!==scope||typeof t.id!=='string'||!t.id||t.id.length>160||dt.toISOString()!==t.at)throw Error();anchor={dt,id:t.id}}catch{throw bad()}}
 const bounded=anchor?{OR:[{createdAt:{lt:anchor.dt}},{createdAt:anchor.dt,id:{lt:anchor.id}}]}:{}
 return db.$transaction(async tx=>{const all=await tx.walletTopups.groupBy({by:['status'],where:owner(a),_count:{_all:true}}),rows=await tx.walletTopups.findMany({where:{...owner(a),...status!=='all'&&{status},...bounded},orderBy:[{createdAt:'desc'},{id:'desc'}],take:+raw+1,select:fields}),counts:Record<string,number>={all:0,pending:0,credited:0,failed:0,cancelled:0,rejected:0,other:0};for(const x of all){counts.all+=x._count._all;counts[countable.some(k=>k===x.status)?x.status:'other']+=x._count._all}
  const page=rows.slice(0,+raw),last=page.at(-1);return {ownerId:a.id,status,counts,matching:counts[status],records:page.map(basis),nextCursor:rows.length>+raw&&last?Buffer.from(JSON.stringify({s:scope,at:last.createdAt.toISOString(),id:last.id})).toString('base64url'):null}
 })
}
