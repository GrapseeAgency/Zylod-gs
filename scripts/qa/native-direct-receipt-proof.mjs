// Own fresh disposable DB and localhost only, with a precompiled native Retrofit proof on the classpath.
import assert from 'node:assert/strict'
import {realpathSync,statSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const path=process.env.DATABASE_URL?.slice(5), cp=process.env.NATIVE_CHECKOUT_PROOF_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE||'')||
   !/^\/tmp\/zylod-checkout-receipt-native-[\w-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path||!statSync(path).isFile()||!cp)throw Error('Fresh local native proof required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{addressRevision}=await import('../../src/lib/address-book-version.ts')
try{
 for(const table of ['users','orders','payments','products','cartItems'])assert.equal(await db[table].count(),0)
 const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email',email:'fixture-cod-buyer@example.invalid',isEmailVerified:true}})
 const owner=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 const seller=await db.supplierProfiles.create({data:{userId:owner.id,companyName:'Native synthetic mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const category=await db.categories.create({data:{name:'Native fixture textiles',slug:'native-fixture-textiles'}})
 const product=await db.products.create({data:{supplierId:seller.id,categoryId:category.id,name:'Synthetic yarn pack',slug:'native-fixture-yarn',description:'isolated native fixture',unit:'piece',bundleSize:12,weightKg:.141,stockQuantity:25,moq:0.25,currency:'BDT',basePrice:80,isApproved:true,isActive:true}})
 const v=await db.productVariants.create({data:{productId:product.id,variantName:'Grade',variantValue:'নীল',sku:'SYNTHETIC-BLUE',priceOverride:74.5,stockQuantity:20}})
 const address=await db.addresses.create({data:{userId:buyer.id,label:'Fixture mill',addressLine1:'Synthetic receiving gate',city:'Dhaka',district:'Dhaka',country:'Bangladesh',postalCode:'1200'}})
 const session=await createSession(buyer.id)
 const native=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.direct.NativeDirectReceiptProofKt'],{encoding:'utf8',timeout:90000,input:JSON.stringify({session,product:product.id,variant:v.id,address:address.id,revision:addressRevision(address)})+'\n'})
 if(native.status!==0)throw Error('Native direct proof failed: '+(native.stderr||'').slice(-2200))
 assert.equal(await db.orders.count(),1);assert.equal(await db.orderItems.count(),1);assert.equal(await db.walletTransactions.count(),0)
 assert.equal(await db.cartItems.count(),0);assert.equal(await db.payments.count(),1)
 const row=await db.orderItems.findFirstOrThrow();assert.equal(row.quantity,5.25);assert.equal(row.variantId,v.id);assert.equal(row.unitPrice,74.5)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:product.id}})).stockQuantity,19.75)
 assert.equal((await db.productVariants.findUniqueOrThrow({where:{id:v.id}})).stockQuantity,14.75)
 console.log(native.stdout.trim());console.log('SQLite verified: one original order/line, one pending cash record, no cart rows or wallet movement, no second stock decrement.')
}finally{await db.$disconnect()}
