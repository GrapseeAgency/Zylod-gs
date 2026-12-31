// Real checkout writers ONLY on a fresh, isolated local SQLite fixture; no provider/deployment.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),cp=process.env.NATIVE_CONFIRMATION_CP,base=process.env.QA_BASE||''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-confirm-[\w-]+\.sqlite$/.test(file||'')||
 realpathSync(file)!==file||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||!cp)throw Error('Fresh synthetic native confirmation DB required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{addressRevision}=await import('../../src/lib/address-book-version.ts')
try{
 for(const tab of ['users','orders','payments','walletTransactions','products'])assert.equal(await db[tab].count(),0)
 const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email',email:'fixture-cod-buyer@example.invalid',isEmailVerified:true}}),visitor=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
 const owner=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 const seller=await db.supplierProfiles.create({data:{userId:owner.id,companyName:'Synthetic confirmation mill',...Object.fromEntries(
 ['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const category=await db.categories.create({data:{name:'Synthetic fibre',slug:'native-051-fibre'}})
 const product=await db.products.create({data:{supplierId:seller.id,categoryId:category.id,name:'Synthetic fibre pack',slug:'native-051-pack',description:'Disposable fixture',basePrice:15.25,stockQuantity:40,moq:.25,unit:'kg',isActive:true,isApproved:true}})
 const address=await db.addresses.create({data:{userId:buyer.id,label:'Fixture',addressLine1:'Fixture',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'}})
 const wallet=await db.wallets.create({data:{userId:buyer.id,balance:60,currency:'BDT'}})
 const token=await createSession(buyer.id),other=await createSession(visitor.id)
 async function place(paymentMethod){const r=await fetch(base+'/api/orders/create-direct/reviewed-address',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':randomUUID()},
 body:JSON.stringify({shippingAddressId:address.id,expectedShippingAddressRevision:addressRevision(address),paymentMethod,acceptSeparateShipping:true,productId:product.id,quantity:1.25,expectedUnitPrice:15.25})})
 assert.equal(r.status,201,'fixture checkout HTTP '+r.status);const j=await r.json();assert.ok(j.data.orderId);return j.data.orderId}
 const actual=await place('wallet'),cash=await place('cod')
 async function history(id,method,status,orderStatus){
   const o=await db.orders.create({data:{buyerId:buyer.id,orderNumber:id,totalAmount:19.06,paymentStatus:orderStatus}})
   await db.payments.create({data:{orderId:o.id,method,amount:19.06,status,transactionId:id+'-record',paidAt:status==='success'?new Date():null}});return o.id}
 const legacy=await history('synthetic-legacy','wallet','success','paid'),manual=await history('synthetic-manual','bank_transfer','pending','unpaid')
 const balances=async()=>[await db.orders.count(),await db.payments.count(),await db.walletTransactions.count(),(await db.wallets.findUniqueOrThrow({where:{id:wallet.id}})).balance,(await db.products.findUniqueOrThrow({where:{id:product.id}})).stockQuantity]
 const before=await balances();assert.deepEqual(before,[4,4,1,40.94,37.5])
 const run=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.checkout.NativeConfirmationProofKt'],{input:[buyer.id,token,other,actual,cash,legacy,manual].join('\n')+'\n',encoding:'utf8',timeout:90000})
 if(run.status!==0)throw Error('Native confirmation proof: '+run.stderr.slice(-1300))
 assert.deepEqual(await balances(),before);console.log(run.stdout.trim());console.log('Both 051 reads and negative checks left all four orders, four payments, single wallet debit, balance and stock unchanged.')
}finally{await db.$disconnect()}
