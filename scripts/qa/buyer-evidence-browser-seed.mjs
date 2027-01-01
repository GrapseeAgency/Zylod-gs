import {realpathSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path||!/^\/tmp\/zylod-browser-evidence-[\w-]+\/fixture.sqlite$/.test(path)||realpathSync(path)!==path)throw Error('Disposable localhost database required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 if(await db.users.count())throw Error('Empty fixture required')
 const sessions={},date=new Date('2026-12-10T12:00:00.000Z')
 for(const w of [320,360,768,1440]){
  const user='buyer-'+w,po='order-'+w,ret='return-'+w
  await db.users.create({data:{id:user,userType:'buyer',authProvider:'email'}})
  sessions[w]={id:user,token:await createSession(user)}
  await db.orders.create({data:{id:po,orderNumber:'WHOLESALE-'+w,buyerId:user,paymentStatus:'paid',totalAmount:62.5}})
  await db.returnRequests.create({data:{id:ret,returnNumber:'RETURN-'+w,buyerId:user,orderId:po,status:'approved'}})
  await db.payments.createMany({data:Array.from({length:23},(_,i)=>({id:'p-'+w+'-'+String(i).padStart(2,'0'),orderId:po,status:'pending',amount:7.25,method:'bank_transfer',transactionId:i===0?'buyer-ref-'+w:null,gatewayResponse:i===0?JSON.stringify({submittedAt:date.toISOString()}):null}))})
  await db.payments.create({data:{id:'old-'+w,orderId:po,status:'failed',amount:3,method:'mobile_banking',gatewayResponse:'PRIVATE-NOT-A-BANK-REASON'}})
  await db.refunds.createMany({data:Array.from({length:23},(_,i)=>({id:'r-'+w+'-'+String(i).padStart(2,'0'),orderId:po,returnRequestId:ret,buyerId:user,status:'processed',method:'bank_transfer',amount:7.25,reference:'refund-'+w+'-'+i,processedById:'staff',createdAt:date}))})
  await db.outboundTransferRecords.create({data:{rail:'return_refund',beneficiaryUserId:user,ledgerEntryId:'r-'+w+'-00',method:'bank_transfer',amount:7.25,reference:'refund-'+w+'-0',referenceKey:'REFUND-'+w+'-0',settledAt:date,statementLocator:'PRIVATE-EVIDENCE',attestedById:'staff'}})
  const wallet=await db.wallets.create({data:{userId:user,currency:'BDT',balance:10}})
  await db.walletTransactions.create({data:{id:'credit-'+w,walletId:wallet.id,amount:7.25,type:'refund',relatedEntityId:'r-'+w+'-00',postingCurrency:'USD',balanceAfter:7.25}})
  await db.walletTransactions.create({data:{id:'unrelated-'+w,walletId:wallet.id,amount:2.75,type:'deposit',postingCurrency:'BDT',balanceAfter:10}})
 }
 writeFileSync(join(dirname(path),'actors.json'),JSON.stringify(sessions),{mode:0o600})
}finally{await db.$disconnect()}
