// Requires two local instances on the SAME new disposable DB. The first may be
// the previous production build; its receipts must be readable without refiling.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const base=process.env.QA_BASE,first=process.env.QA_RECEIPT_ORIGIN||base,file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||![base,first].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x||''))||
   !/^\/tmp\/zylod-checkout-receipt-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('New local receipt fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{addressRevision}=await import('../../src/lib/address-book-version.ts')
const tokenHeaders=t=>({'Content-Type':'application/json',Authorization:'Bearer '+t})
async function post(origin,path,body,token,key){
  const r=await fetch(origin+path,{method:'POST',headers:{...tokenHeaders(token),...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)})
  return {s:r.status,j:await r.json(),cache:r.headers.get('Cache-Control')}
}
try{
  assert.equal(await db.users.count(),0)
  const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email',email:null,phone:null,isPhoneVerified:true,isEmailVerified:true}})
  const owner=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
  const seller=await db.supplierProfiles.create({data:{userId:owner.id,companyName:'Receipt fixture mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
  const cat=await db.categories.create({data:{name:'Fixture cloth',slug:'receipt-cloth'}})
  const product=await db.products.create({data:{supplierId:seller.id,categoryId:cat.id,name:'Measured cloth',slug:'measured-cloth',description:'Receipt regression only',unit:'kg',stockQuantity:20,moq:0.25,basePrice:15.25,isActive:true,isApproved:true}})
  const address=await db.addresses.create({data:{userId:buyer.id,label:'Fixture mill',addressLine1:'Fixture receiving gate',city:'Dhaka',district:'Dhaka',country:'Bangladesh',postalCode:'1200'}})
  const cart=await db.carts.create({data:{buyerId:buyer.id}})
  const row=await db.cartItems.create({data:{cartId:cart.id,productId:product.id,supplierId:seller.id,quantity:1.25}})
  const token=await createSession(buyer.id)
  const header={shippingAddressId:address.id,expectedShippingAddressRevision:addressRevision(address),paymentMethod:'cod',acceptSeparateShipping:true}
  const line={productId:product.id,quantity:1.25,expectedUnitPrice:15.25}
  const cases=[{path:'/api/orders/create-direct',cmd:{...line,...header},key:randomUUID()},
               {path:'/api/orders',cmd:{...header,items:[line],cartItemIds:[row.id]},key:randomUUID()}]
  const state=async()=>JSON.stringify({orders:await db.orders.count(),lines:await db.orderItems.count(),pay:await db.payments.count(),
    wallet:await db.walletTransactions.count(),cart:await db.cartItems.count(),notifications:await db.notifications.count(),
    stock:await db.products.findFirst({where:{id:product.id},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}})})
  const get=async path=>{const r=await fetch(base+path,{headers:tokenHeaders(token)});assert.equal(r.status,200);return (await r.json()).data}
  const staleFlags=await get('/api/profile/me');assert.equal(staleFlags.isEmailVerified,false);assert.equal(staleFlags.isPhoneVerified,false)
  const evidence=await get('/api/profile/verification');assert.deepEqual(evidence.contacts,{email:'not_recorded',phone:'not_recorded'});assert.equal((await get('/api/orders/payment-options')).codEligible,false)
  const empty=await state()
  for(const c of cases){const denied=await post(base,c.path,c.cmd,token,c.key);assert.equal(denied.s,403,JSON.stringify(denied));assert.equal(denied.j.code,'COD_VERIFICATION_REQUIRED');assert.equal(await state(),empty)}
  // An actual recorded, verified contact is required. Neither the profile nor commercial discounts substitute for it.
  await db.users.update({where:{id:buyer.id},data:{email:'fixture-cod-buyer@example.invalid'}})
  assert.equal((await get('/api/orders/payment-options')).codEligible,true)
  for(const c of cases){
    const before=await state(),q=await post(base,c.path+'/receipt',c.cmd,token,c.key)
    assert.equal(q.s,404,JSON.stringify(q));assert.equal(q.j.code,'CHECKOUT_RECEIPT_NOT_FOUND');assert.equal(await state(),before)
    assert.equal((await post(base,c.path+'/receipt',c.cmd,token)).s,400)
    const r=await post(first,c.path,c.cmd,token,c.key);assert.equal(r.s,201,JSON.stringify(r));c.receipt=r.j;assert.equal(r.j.data.paymentMethod,'cod')
  }
  assert.equal(await db.orders.count(),2);assert.equal(await db.cartItems.count(),0)
  // The originally selected address is gone and the buyer's current contact
  // verification no longer qualifies a new COD filing. Simulate later state locally.
  await db.addresses.delete({where:{id:address.id}})
  await db.products.update({where:{id:product.id},data:{basePrice:99,stockQuantity:0,isActive:false}})
  await db.users.update({where:{id:buyer.id},data:{email:null,phone:null,isEmailVerified:true,isPhoneVerified:true}})
  const nextSession=await createSession(buyer.id),baseline=await state()
  for(const c of cases){
    const replay=await post(base,c.path,c.cmd,nextSession,c.key)
    assert.equal(replay.s,200,JSON.stringify(replay));assert.deepEqual(replay.j,c.receipt)
    const recovered=await post(base,c.path+'/receipt',c.cmd,nextSession,c.key)
    assert.equal(recovered.s,200);assert.deepEqual(recovered.j,c.receipt);assert.match(recovered.cache,/no-store/)
    const mismatch=await post(base,c.path+'/receipt',{...c.cmd,paymentMethod:'bank_transfer'},nextSession,c.key)
    assert.equal(mismatch.s,409)
    const newKey=randomUUID(),fresh=await post(base,c.path,c.cmd,nextSession,newKey)
    assert.equal(fresh.s,403);assert.equal(fresh.j.code,'COD_VERIFICATION_REQUIRED')
    assert.equal((await post(base,c.path+'/receipt',c.cmd,nextSession,newKey)).s,404)
    assert.equal(await state(),baseline)
    console.log('PASS '+c.path+': previous-build exact receipt and current-key replay after changed commercial terms and eligibility; unknown lookup never files, mismatched intent refused, new COD unchanged')
  }
}finally{await db.$disconnect()}
