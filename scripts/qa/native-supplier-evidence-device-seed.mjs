import {realpathSync} from 'node:fs'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
const filename='db/native-supplier-evidence.db'
assert.equal(process.env.DATABASE_URL,'file:../'+filename);assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1');assert(realpathSync(filename).endsWith('/'+filename))
const email=process.env.QA_SUPPLIER_EMAIL,pw=process.env.QA_SUPPLIER_PASSWORD;assert(/^evidence[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>10)
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const u=await db.users.create({data:{id:'qa-earn-seller',email,passwordHash:await bcrypt.hash(pw,10),userType:'supplier',authProvider:'email',isEmailVerified:true,accountStatus:'active'}})
 const supplier=await db.supplierProfiles.create({data:{userId:u.id,companyName:'Synthetic evidence firm',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture only'])),verificationStatus:'approved'}})
 const buyer=await db.users.create({data:{id:'qa-earn-buyer',authProvider:'email',userType:'buyer'}})
 const order=await db.orders.create({data:{id:'qa-earn-order',orderNumber:'QA-ORDER-116',buyerId:buyer.id,totalAmount:22.25,paymentStatus:'paid'}}),at=new Date('2026-12-09T18:00:00.000Z')
 for(const [id,sub,freight] of [['left',11,1.01],['right',10,0.24]])await db.subOrders.create({data:{id:'qa-earn-'+id,orderId:order.id,supplierId:supplier.id,subtotal:sub,shippingCost:freight,status:'delivered',createdAt:at}})
 const w=await db.wallets.create({data:{id:'qa-earn-wallet',userId:u.id,balance:130.02,currency:'USD'}})
 await db.walletTransactions.create({data:{id:'qa-earn-bdt-post',walletId:w.id,type:'payout',amount:7.25,balanceAfter:7.25,relatedEntityId:order.id,postingCurrency:'BDT',createdAt:at}})
 await db.walletTransactions.create({data:{id:'qa-earn-unknown-post',walletId:w.id,type:'payout',amount:3.25,balanceAfter:10.5,relatedEntityId:null,postingCurrency:null,createdAt:at}})
 await db.escrowAccounts.create({data:{buyerId:buyer.id,supplierId:supplier.id,orderId:order.id,amount:7.25,fundingCurrency:'BDT',status:'released'}})
 await db.sellerPayouts.create({data:{supplierId:supplier.id,amount:55.01,method:'bank_transfer',status:'processing'}})
 await db.buyerPayouts.create({data:{userId:u.id,amount:65.01,method:'bank_transfer',status:'pending'}})
}finally{await db.$disconnect()}
