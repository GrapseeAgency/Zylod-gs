// Exercises existing posting handlers on a newly created local SQLite file.
// External transfer evidence is synthetic. No bank, provider, inbox or
// production socket is contacted. No historical row is backfilled.
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
process.env.DATABASE_URL='file:'+join(mkdtempSync(join(tmpdir(),'zylod-posting-links-')),'test.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const {NextRequest}=await import('next/server')
const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
  const u=new URL(req.url)
  if(u.pathname==='/broadcast')return Response.json({ok:true})
  const match=/^\/qa\/(buyer|seller|posting)\/([^/]+)$/.exec(u.pathname)
  if(!match)return new Response(null,{status:404})
  const request=new NextRequest(req),params=Promise.resolve({id:match[2]})
  return match[1]==='buyer'?buyer.PATCH(request,{params}):match[1]==='seller'?seller.PATCH(request,{params}):detail.GET(request,{params})
}})
process.env.DELIVERY_SOCKET_URL=server.url.origin
const [{db},{createSession},buyer,seller,detail,{creditVerifiedTopup}]=await Promise.all([
 import('../../src/lib/db'),import('../../src/lib/auth'),import('../../src/app/api/admin/buyer-payouts/[id]/route'),
 import('../../src/app/api/admin/payouts/[id]/route'),import('../../src/app/api/wallet/transactions/[id]/route'),import('../../src/lib/payments/credit')])
try{
 for(const [id,userType] of [['a','admin'],['b','buyer'],['s','supplier']])await db.users.create({data:{id,userType,authProvider:'email',isEmailVerified:true}})
 await db.supplierProfiles.create({data:{id:'sp',userId:'s',companyName:'Fixture',nidNumber:'QA',nidFrontImageUrl:'qa',nidBackImageUrl:'qa',tradeLicenseNumber:'QA',tradeLicenseImageUrl:'qa',tinNumber:'QA',bankAccountName:'Test',bankAccountNumber:'QA',bankName:'Fixture',branch:'QA'}})
 for(const userId of ['b','s'])await db.wallets.create({data:{id:'w'+userId,userId,currency:'BDT',balance:100}})
 const legacy=await db.walletTransactions.create({data:{id:'historical',walletId:'wb',type:'withdrawal',amount:-5,balanceAfter:100,description:'bank in a note only'}})
 const b=await db.buyerPayouts.create({data:{userId:'b',amount:12.25,method:'bank_transfer',destination:'0123456789'}})
 const s=await db.sellerPayouts.create({data:{supplierId:'sp',amount:12.25,method:'nagad',destination:'0998765432'}})
 const admin=await createSession('a'), buyerToken=await createSession('b'),sellerToken=await createSession('s')
 const get=async(id:string,token:string)=>{const res=await fetch(server.url.origin+'/qa/posting/'+id,{headers:{Authorization:'Bearer '+token}});assert.equal(res.status,200);return (await res.json()).data}
 for(const [kind,record,user,method,suffix,token] of [['buyer',b,'b','bank_transfer','6789',buyerToken],['seller',s,'s','nagad','5432',sellerToken]] as const){
   const reference='SYNTHETIC-'+kind+'-MATCHED',request={action:'complete',reference,transferEvidence:{amount:12.25,settledAt:new Date().toISOString(),statementLocator:'disposable:'+kind,beneficiaryConfirmed:true,completedExternally:true}}
   const r=await fetch(server.url.origin+'/qa/'+kind+'/'+record.id,{method:'PATCH',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/json'},body:JSON.stringify(request)})
   assert.equal(r.status,200,kind+' locally recorded')
   const posting=await db.walletTransactions.findFirstOrThrow({where:{walletId:'w'+user,type:'withdrawal',amount:-12.25}})
   const view=await get(posting.id,token);assert.equal(view.evidence.basis,'operator_attested_payout',kind+' explicitly linked')
   assert.equal(view.evidence.maskedBeneficiary,'•••• '+suffix);assert.equal(view.paymentMethod,method);assert.equal(view.balanceAfter,87.75);assert.equal(view.fee,0)
   assert.equal(await db.outboundTransferRecords.count({where:{ledgerEntryId:record.id}}),1)
 }
 const topup=await db.walletTopups.create({data:{userId:'b',provider:'bkash',reference:'SYNTHETIC-PROVIDER-TOPUP',currency:'BDT',amount:1.25,status:'pending'}})
 await creditVerifiedTopup({reference:topup.reference,gatewayTrxId:'SYNTHETIC-GATEWAY-TRX',providerDescription:'No rail appears here'})
 const p=await db.walletTransactions.findFirstOrThrow({where:{walletId:'wb',type:'deposit',amount:1.25}})
 assert.equal((await get(p.id,buyerToken)).evidence.basis,'credited_topup');assert.equal((await get(p.id,buyerToken)).paymentMethod,'bkash')
 assert.equal((await get(p.id,buyerToken)).balanceAfter,89)
 // Provider IDs are unique per provider, not across providers. Do not
 // silently choose one in an ambiguous restored history.
 await db.walletTopups.create({data:{userId:'b',provider:'nagad',reference:'QA-SEPARATE-ORIGINAL',gatewayTrxId:'SYNTHETIC-GATEWAY-TRX',currency:'BDT',amount:1.25,status:'credited',creditedAt:new Date()}})
 assert.equal((await get(p.id,buyerToken)).paymentMethod,null)
 assert.equal((await get(legacy.id,buyerToken)).evidence.basis,'wallet_record_only')
 assert.deepEqual(await db.walletTransactions.findUnique({where:{id:legacy.id}}),legacy)
 console.log('PASS existing buyer + supplier payout posting handlers: one synthetic debit and one matched attestation per rail, masked destinations, original 87.75 balances. Actual topup writer +1.25, unique provider reference, ambiguous restored reference unknown; unlinked historical row unchanged.')
}finally{server.stop();await db.$disconnect()}
