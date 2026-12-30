import assert from 'node:assert/strict'
import {realpathSync,writeFileSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-buyer-dashboard-money-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Dedicated disposable dashboard fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const today=new Date(),dhaka=new Date(today.getTime()+6*3600000)
const start=(offset,delta=0)=>new Date(Date.UTC(dhaka.getUTCFullYear(),dhaka.getUTCMonth()+offset,1)-6*3600000+delta)
try{
 assert.equal(await db.users.count(),0)
 const buyers=[]
 for(const id of ['buyer-one','buyer-two']){await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});buyers.push({id,token:await createSession(id)})}
 await db.users.create({data:{id:'fixture-seller',userType:'supplier',authProvider:'email'}})
 await db.supplierProfiles.create({data:{id:'mill',userId:'fixture-seller',companyName:'Test mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const rows=[
 ['past',970.56,'partial',-9,['delivered'],{couponApplied:{code:'TWENTY',discount:4.33},shippingDiscount:{amount:2.22}}],
 ['unpaid',950,'unpaid',-1,['pending','cancelled'],{couponApplied:null,shippingDiscount:null}],
 ['old-marker',23,'paid',-2,['shipped'],null],
 ['cancel',12.11,'refunded',-3,['cancelled'],null],
 ['other-buyer',700,'paid',-2,['shipped'],null],
 ]
 for(const [id,totalAmount,paymentStatus,offset,ships,parts] of rows){
  await db.orders.create({data:{id,buyerId:id==='other-buyer'?'buyer-two':'buyer-one',orderNumber:'fixture-'+id,totalAmount,paymentStatus,placedAt:start(offset),checkoutReceipt:parts?JSON.stringify({success:true,data:{orderId:id,...parts}}):null}})
  for(const [idx,status] of ships.entries())await db.subOrders.create({data:{id:id+'-'+idx,orderId:id,supplierId:'mill',subtotal:0,status}})
 }
 for(const [id,orderId,amount,status,date] of [
  ['outside','past',40.11,'success',start(-5,-1)],['inside','past',25.25,'success',start(-5)],
  ['now','past',10.02,'success',start(0)],['undated','past',3.09,'success',null],
  ['cancelled-payment','cancel',12.11,'success',start(-4)],['pending','unpaid',16.07,'pending',null],
  ['failed','unpaid',21.39,'failed',null],['other','other-buyer',699.992,'success',start(-6)],['legacy-a','other-buyer',0.004,'success',start(-4)],['legacy-b','other-buyer',0.004,'success',start(-3)],
 ])await db.payments.create({data:{id,orderId,amount,status,method:'bank_transfer',paidAt:date}})
 for(const [id,orderId,amount,status] of [['return-ok','past',8.12,'processed'],['return-old','past',1.01,'processed'],['not-done','past',77,'pending']]){
  await db.refunds.create({data:{id,orderId,buyerId:'buyer-one',returnRequestId:'synthetic-'+id,amount,status,method:'cash',reference:'QA-'+id,processedById:'fixture-operator',createdAt:start(-2)}})
 }
 for(const [rail,ledgerEntryId,amount,offset,scope] of [['return_refund','return-ok',8.12,-2,null],['cancellation_refund','cancel',12.11,-1,JSON.stringify({cancelledSubOrderIds:['cancel-0']})]]){
  await db.outboundTransferRecords.create({data:{referenceKey:'QA-'+rail,rail,ledgerEntryId,beneficiaryUserId:'buyer-one',amount,method:'cash',reference:'QA-'+rail,statementLocator:'synthetic',scopeJson:scope,attestedById:'fixture-operator',settledAt:start(offset)}})
 }
 await db.userCoupons.create({data:{userId:'buyer-one',couponId:'personal',code:'TWENTY',title:'Synthetic percent',discountLabel:'20%',discountStyle:'percentage',savingsBDT:20,status:'used',usedOnOrder:'past',validUntil:start(1)}})
 await db.coupons.create({data:{userId:'buyer-one',code:'EARNED-FACE',discountType:'fixed',discountPercent:100,usedCount:1,usageLimit:1,validFrom:start(-8),validUntil:start(1)}})
 writeFileSync(path+'.fixture.json',JSON.stringify({buyers}),{mode:0o600})
 console.log('Five synthetic historical orders; success with/without dates, pending/failed proofs, two return records and one cancellation, source receipt coupons.')
}finally{await db.$disconnect()}
