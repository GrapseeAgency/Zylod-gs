import {Prisma,type privacyRequestFilings} from '@prisma/client'
import {z} from 'zod'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {policyRevision} from './registration-consent'
type Tx=Prisma.TransactionClient
export const kinds=['access','deletion','portability','rectification','restriction','objection'] as const
export const indicators=['active_listing','nonzero_wallet','pending_withdrawal','open_shipment','unreconciled_payment','held_escrow','open_return','open_dispute','open_sample'] as const
type Review={policyRevisionId:string|null;obligationIndicators:string[]}
const schema=z.object({ownerId:z.string().min(1).max(180),requestType:z.enum(kinds),expected:z.object({policyRevisionId:z.string().regex(/^[a-f0-9]{64}$/).nullable(),obligationIndicators:z.array(z.enum(indicators)).max(indicators.length)}).strict(),acknowledgeRequestOnly:z.literal(true)}).strict()
type Command=z.infer<typeof schema>
export class RightsProblem extends Error {constructor(readonly status:number,readonly code:string){super(code)}}
export const capabilities={requestOnly:true,automaticExport:false,automaticErasure:false,accountDeactivation:false,deadlinePromised:false,obligationReviewComplete:false,indicatorScope:'own_trade_and_financial_records_only',ticketAudience:'account_owner_and_support_admins'} as const
export async function parseReview(req:Request){const reader=req.body?.getReader();if(!reader)throw new RightsProblem(400,'INVALID_PRIVACY_REQUEST');const chunks:Uint8Array[]=[];let bytes=0
 try{while(true){const n=await reader.read();if(n.done)break;bytes+=n.value.length;if(bytes>8192){await reader.cancel();throw new RightsProblem(413,'PRIVACY_REQUEST_TOO_LARGE')}chunks.push(n.value)}}finally{reader.releaseLock()}
 let raw:unknown;try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new RightsProblem(400,'INVALID_PRIVACY_REQUEST')}
 const parsed=schema.safeParse(raw);if(!parsed.success)throw new RightsProblem(400,'INVALID_PRIVACY_REQUEST')
 const c=parsed.data,arr=c.expected.obligationIndicators;if(arr.length!==new Set(arr).size)throw new RightsProblem(400,'INVALID_PRIVACY_REQUEST')
 return {...c,expected:{policyRevisionId:c.expected.policyRevisionId,obligationIndicators:indicators.filter(k=>arr.includes(k))}}
}
const recentMs=10*60_000
export function freshness(at:Date|null|undefined,now=Date.now()){const stamp=at?.getTime();const recent=stamp!==undefined&&stamp<=now&&now-stamp<recentMs;return {recent,validUntil:stamp===undefined?null:new Date(stamp+recentMs).toISOString(),windowSeconds:recentMs/1000}}
async function review(tx:Tx,id:string):Promise<Review>{
 const doc=await tx.legalDocuments.findUnique({where:{docType:'privacy_policy'}}),s=await tx.supplierProfiles.findUnique({where:{userId:id},select:{id:true}}),scope={OR:[{order:{buyerId:id}},...s?[{supplierId:s.id}]:[]]},trade={OR:[{buyerId:id},...s?[{supplierId:s.id}]:[]]}
 // A seller owning one shipment cannot infer a sibling's private return, complaint or payment.
 // Order-wide records below require the actual buyer; seller-side checks use direct supplier keys.
 const [active,wallet,buyerPayout,sellerPayout,shipment,payment,escrow,returns,dispute,sample]=await Promise.all([
  s?tx.products.findFirst({where:{supplierId:s.id,isActive:true},select:{id:true}}):null,tx.wallets.findUnique({where:{userId:id},select:{balance:true}}),
  tx.buyerPayouts.findFirst({where:{userId:id,status:{in:['pending','processing']}},select:{id:true}}),s?tx.sellerPayouts.findFirst({where:{supplierId:s.id,status:{in:['pending','processing']}},select:{id:true}}):null,
  tx.subOrders.findFirst({where:{...scope,status:{notIn:['delivered','returned','cancelled']}},select:{id:true}}),
  tx.payments.findFirst({where:{order:{buyerId:id},status:'pending',transactionId:{not:null}},select:{id:true}}),
  tx.escrowAccounts.findFirst({where:{...trade,status:{in:['held','partial_release']}},select:{id:true}}),
  tx.returnRequests.findFirst({where:{buyerId:id,status:{in:['pending','approved']}},select:{id:true}}),
  tx.complaints.findFirst({where:{buyerId:id,status:{in:['open','in_review']}},select:{id:true}}),
  tx.sampleOrders.findFirst({where:{...trade,status:{in:['requested','shipped']}},select:{id:true}})
 ])
 const show=[!!active,!!wallet&&wallet.balance!==0,!!buyerPayout||!!sellerPayout,!!shipment,!!payment,!!escrow,!!returns,!!dispute,!!sample]
 return {policyRevisionId:doc?.isActive&&(doc.contentEn.trim()||doc.contentBn?.trim())?policyRevision(doc).revisionId:null,obligationIndicators:indicators.filter((_,i)=>show[i])}
}
const receipt=(r:privacyRequestFilings)=>({id:r.id,ownerId:r.userId,requestType:r.requestType,ticketId:r.ticketId,filedAt:r.filedAt.toISOString(),review:JSON.parse(r.reviewJson) as Review,source:'owner_privacy_request',exportGenerated:false,accountDeactivated:false,erasurePerformed:false})
export const dashboard=async(tx:Tx,id:string,at:Date|null|undefined)=>({ownerId:id,requestTypes:kinds,review:await review(tx,id),reauthentication:freshness(at),capabilities})
export async function recall(tx:Tx,id:string,k:string){const row=await tx.privacyRequestFilings.findUnique({where:{userId_requestKey:{userId:id,requestKey:k}}});if(!row)throw new RightsProblem(404,'PRIVACY_FILING_NOT_FOUND');return receipt(row)}
export async function file(id:string,sessionId:string,k:string,c:Command){if(c.ownerId!==id)throw new RightsProblem(409,'ACCOUNT_CHANGED')
 const text=JSON.stringify(c.expected)
 async function prior(tx:Tx){const row=await tx.privacyRequestFilings.findUnique({where:{userId_requestKey:{userId:id,requestKey:k}}});if(!row)return null;if(row.requestType!==c.requestType||row.reviewJson!==text)throw new RightsProblem(409,'PRIVACY_INTENT_CHANGED');return {created:false,data:receipt(row)}}
 try{return await checkoutTransaction(true,async tx=>{
  const old=await prior(tx);if(old)return old
  const session=await tx.sessions.findFirst({where:{id:sessionId,userId:id,expiresAt:{gt:new Date()},user:{accountStatus:'active'}},select:{credentialVerifiedAt:true}})
  if(!session||!freshness(session.credentialVerifiedAt).recent)throw new RightsProblem(403,'RECENT_SIGN_IN_REQUIRED')
  const current=await review(tx,id);if(JSON.stringify(current)!==text)throw new RightsProblem(409,'REVIEWED_PRIVACY_CONTEXT_CHANGED')
  // This is an existing private support desk, not an export/deletion authority.
  // Keep trade/financial indicators in the owner's immutable filing, not unsolicited messages.
  const ticket=await tx.supportTickets.create({data:{userId:id,category:'account_issue',subject:'Account data request: '+c.requestType,description:'Account holder requested a review for '+c.requestType+'. No export, erasure, account deactivation, deadline or approval has been confirmed.',priority:'medium'}})
  const row=await tx.privacyRequestFilings.create({data:{userId:id,requestKey:k,requestType:c.requestType,ticketId:ticket.id,reviewJson:text}})
  return {created:true,data:receipt(row)}
 })}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e;const r=await db.$transaction(prior);if(r)return r;throw e}
}
type Cursor={owner:string;source:string;date:string;id:string}
export async function history(tx:Tx,id:string,q:URLSearchParams){const source=q.get('source')??'reviewed'
 if(!['reviewed','legacy'].includes(source)||[...q.keys()].some(k=>!['view','source','after'].includes(k))||[...new Set(q.keys())].some(k=>q.getAll(k).length!==1))throw new RightsProblem(400,'INVALID_PRIVACY_HISTORY')
 let after:Cursor|null=null;const encoded=q.get('after')
 if(encoded!==null){try{if(!encoded||encoded.length>1200)throw Error();const p=JSON.parse(Buffer.from(encoded,'base64url').toString());if(p.owner!==id||p.source!==source||typeof p.id!=='string'||!p.id||p.id.length>200||typeof p.date!=='string'||new Date(p.date).toISOString()!==p.date)throw Error();after=p}catch{throw new RightsProblem(400,'INVALID_PRIVACY_HISTORY')}}
 const seek=(value:string)=>after?{OR:[{[value]:{lt:new Date(after.date)}},{[value]:new Date(after.date),id:{lt:after.id}}]}:{}
 const rows=source==='reviewed'?(await tx.privacyRequestFilings.findMany({where:{userId:id,...seek('filedAt')},orderBy:[{filedAt:'desc'},{id:'desc'}],take:21})).map(r=>({...receipt(r),legacy:false})):
 (await tx.contactSubmissions.findMany({where:{userId:id,category:'data_rights',...seek('createdAt')},orderBy:[{createdAt:'desc'},{id:'desc'}],take:21,select:{id:true,subject:true,createdAt:true,status:true}})).map(r=>({id:r.id,ownerId:id,source:'historical_contact_submission',requestType:kinds.find(t=>r.subject==='Data Rights Request: '+t.toUpperCase())??'unspecified',ticketId:null,filedAt:r.createdAt.toISOString(),intakeStatus:r.status,legacy:true,exportGenerated:false,accountDeactivated:false,erasurePerformed:false}))
 const items=rows.slice(0,20),last=items.at(-1);return {ownerId:id,source,items,nextCursor:rows.length>20&&last?Buffer.from(JSON.stringify({owner:id,source,id:last.id,date:last.filedAt})).toString('base64url'):null,fulfillmentConfirmed:false}
}
