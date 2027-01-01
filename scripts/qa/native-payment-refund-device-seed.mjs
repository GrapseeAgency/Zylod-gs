import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1' && process.env.DATABASE_URL==='file:../db/native-payment-refund.db' && realpathSync('db/native-payment-refund.db').endsWith('/db/native-payment-refund.db'))
const {db}=await import('../../src/lib/db.ts')
try{
 const at=new Date('2026-12-12T11:00:00Z'),o='qa-evidence-owner',order='qa-evidence-order',ret='qa-evidence-return'
 if(process.argv[2]==='advance'){
  const r=await db.payments.updateMany({where:{id:'qa-attempt-pending',status:'pending',orderId:order,transactionId:'QA-REPORTED-ONE'},data:{status:'failed',gatewayResponse:JSON.stringify({submittedAt:at.toISOString(),verification:{actorType:'seller',action:'reject',at:at.toISOString()}})}})
  assert.equal(r.count,1)
 }else{
  assert.equal(await db.users.count(),0);const email=process.env.QA_EVIDENCE_EMAIL,pw=process.env.QA_EVIDENCE_PASSWORD
  assert(/^evidence[a-f0-9]+@example\.invalid$/.test(email) && pw.length>10)
  await db.users.create({data:{id:o,email,passwordHash:await bcrypt.hash(pw,10),isEmailVerified:true,authProvider:'email',userType:'buyer',accountStatus:'active'}})
  await db.buyerProfiles.create({data:{userId:o,fullName:'Synthetic evidence buyer'}})
  await db.orders.create({data:{id:order,buyerId:o,orderNumber:'QA-EVIDENCE-ORDER',totalAmount:52.05,paymentStatus:'paid'}})
  await db.payments.create({data:{id:'qa-attempt-pending',orderId:order,method:'bank_transfer',amount:25.01,status:'pending',transactionId:'QA-REPORTED-ONE',gatewayResponse:JSON.stringify({submittedAt:at.toISOString()})}})
  await db.payments.create({data:{id:'qa-attempt-failed',orderId:order,method:'bank_transfer',amount:27.04,status:'failed',transactionId:'QA-HISTORIC-TWO',gatewayResponse:'unknown historical source'}})
  await db.returnRequests.create({data:{id:ret,buyerId:o,orderId:order,returnNumber:'QA-RETURN',status:'approved'}})
  await db.refunds.create({data:{id:'qa-refund-1042',orderId:order,buyerId:o,returnRequestId:ret,amount:7.25,method:'bank_transfer',reference:'QA-FIXED-REF',status:'processed',processedById:'qa-staff',createdAt:at}})
  await db.outboundTransferRecords.create({data:{rail:'return_refund',ledgerEntryId:'qa-refund-1042',beneficiaryUserId:o,amount:7.25,method:'bank_transfer',reference:'QA-FIXED-REF',referenceKey:'QA-FIXED-REF',statementLocator:'private synthetic',attestedById:'qa-staff',settledAt:at}})
  const w=await db.wallets.create({data:{userId:o,balance:7.25,currency:'USD'}});await db.walletTransactions.create({data:{walletId:w.id,type:'refund',relatedEntityId:'qa-refund-1042',amount:7.25,balanceAfter:7.25,postingCurrency:'USD'}})
 }
}finally{await db.$disconnect()}
