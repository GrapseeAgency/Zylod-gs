import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),cp=process.env.NATIVE_DECISIONS_CP,base=process.env.QA_BASE||''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-decisions-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||!cp)throw Error('Isolated native measurement/feedback proof required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{snapshotOrderFinancials}=await import('../../src/lib/order-financials.ts')
try{
 assert.equal(await db.users.count(),0)
 for(const [id,role] of [['owner','buyer'],['other','buyer'],['seller','supplier'],['admin','admin']])await db.users.create({data:{id,userType:role,authProvider:'email'}})
 const who=await createSession('owner'),other=await createSession('other')
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic loom',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const c=await db.categories.create({data:{slug:'physical-count-fixture',name:'Synthetic'}})
 for(const [id,unit,pack] of [['cloth','kg',1.125],['trim','pcs',12]])await db.products.create({data:{id,supplierId:'mill',categoryId:c.id,name:'Original '+id,slug:'receipt-'+id,description:'Synthetic',unit,bundleSize:pack,basePrice:12,moq:0.25,stockQuantity:39.75,isApproved:true,isActive:true}})
 await db.orders.create({data:{id:'o',buyerId:'owner',orderNumber:'TEST-PHYSICAL-077',totalAmount:48,paymentStatus:'unpaid'}})
 for(const [shipment,status] of [['s','delivered'],['sibling','shipped']]){
  await db.subOrders.create({data:{id:shipment,orderId:'o',supplierId:'mill',status,subtotal:24}})
  for(const [pid,qty] of [['cloth',2.25],['trim',1.5]])await db.orderItems.create({data:{id:shipment+'-'+pid,subOrderId:shipment,productId:pid,quantity:qty,unitPrice:12,totalPrice:qty*12}})
 }
 await db.$transaction(tx=>snapshotOrderFinancials(tx,'o'))
 await db.products.update({where:{id:'cloth'},data:{name:'Different live listing',bundleSize:24,unit:'box'}})
 await db.wallets.create({data:{id:'money',userId:'seller',balance:14.25,currency:'BDT'}})
 await db.escrowAccounts.create({data:{id:'held',orderId:'o',buyerId:'owner',supplierId:'mill',amount:48,status:'held'}})

 const financial=async()=>JSON.stringify({orders:await db.orders.findMany(),shipments:await db.subOrders.findMany(),lines:await db.orderItems.findMany(),wallet:await db.wallets.findMany(),ledger:await db.walletTransactions.findMany(),escrow:await db.escrowAccounts.findMany(),payments:await db.payments.findMany(),catalog:await db.products.findMany(),reviews:await db.reviews.count(),community:await db.feedbackSubmissions.count()})
 const initial=await financial()
 const exec=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeShipmentFilingsProofKt'],{input:[who,other,'o','s','sibling'].join('\n')+'\n',encoding:'utf8',timeout:90000})
 if(exec.status!==0)throw Error(exec.stderr.slice(-1400))
 assert.equal(await financial(),initial);assert.equal(await db.orderServiceFeedback.count(),1);assert.equal(await db.buyerGoodsReceipts.count(),2)
 console.log(exec.stdout.trim());console.log('Unchanged products, stocks, order amounts/status, wallet/escrow/payments, no product review; exactly one private feedback and two physical counts.')
}finally{await db.$disconnect()}
