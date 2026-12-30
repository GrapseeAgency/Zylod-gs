import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('New disposable database/loopback required')
const db=new PrismaClient(),baseline=process.env.QA_ROOT_REVIEW_BASELINE==='1'
const call=async(token,path,method='GET',body=null,key=null,origin=base.origin)=>{const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,...await r.json()}}
const account=async role=>{const r=await call(null,'/api/auth/register','POST',{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),userType:role,authProvider:'email',fullName:'Local review buyer',businessName:'Local company'});assert.equal(r.status,201);return r}
try{
 assert.equal(await db.products.count(),0)
 const [one,two,seller]=await Promise.all([account('buyer'),account('buyer'),account('supplier')]),supplier=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const category=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}}),item=async name=>db.products.create({data:{name,categoryId:category.id,supplierId:supplier.id,sku:randomUUID(),slug:randomUUID(),description:'Local material',unit:'pcs',moq:1,basePrice:12,stockQuantity:10,isApproved:true}})
 const a=await item('Woven cotton'),b=await item('Cotton twill')
 const draft={productId:a.id,rating:4,title:'সুতি কাপড়',comment:'প্যাক ঠিক ছিল',durability:'একবার ধোয়া',images:[]},key=randomUUID()
 const mine=(account,id=a.id)=>call(account?.token,'/api/reviews?view=mine&productId='+id)
 const root=(account,body,key,readOnly=false)=>call(account.token,'/api/reviews','POST',{...body,...(readOnly?{recoverOnly:true}:{})},key)
 const old=await root(one,{...draft,title:'Earlier',comment:'My older root',durability:''},null);assert.equal(old.status,201)
 if(baseline){
  assert(Array.isArray((await mine(two)).data));const first=await root(two,draft,key,true);assert.equal(first.status,201)
  assert.equal((await root(two,draft,key)).status,409)
  console.log('BASELINE own-root query returned public rows, first recoverOnly request created a review, exact lost-ack replay returned ordinary 409.')
 }else{
  assert.equal((await mine(two)).data,null);assert.equal((await mine(one)).data.id,old.data.id);assert.equal((await mine(one)).data.comment,'Earlier\n\nMy older root')
  const untouched=await root(two,draft,key,true);assert.equal(untouched.status,409);assert.equal(untouched.code,'filing_not_found');assert.equal(await db.reviews.count(),1)
  const badRating=await root(two,{...draft,rating:4.6},key);assert.equal(badRating.status,400);assert.equal(await db.reviews.count(),1)
  const alternate=new URL(process.env.QA_OTHER_BASE||base.origin)
  if(alternate.protocol!=='http:'||!['127.0.0.1','localhost'].includes(alternate.hostname)||alternate.pathname!=='/'||alternate.search||alternate.hash||alternate.username||alternate.password)throw Error('Loopback replica required')
  const both=await Promise.all([root(two,draft,key),call(two.token,'/api/reviews','POST',draft,key,alternate.origin)]);assert.deepEqual(both.map(r=>r.status).sort(),[200,201])
  const filed=both.find(r=>r.status===201),original=filed.data
  assert.deepEqual([original.productId,original.rating,original.title,original.comment,original.durability,original.images,original.verifiedPurchase],[a.id,4,draft.title,draft.comment,draft.durability,[],false])
  for(const r of both)assert.deepEqual(r.data,original)
  assert.deepEqual((await root(two,draft,key,true)).data,original)
  const changed=await root(two,{...draft,title:'Other'},key,true);assert.equal(changed.status,409);assert.equal(changed.code,'filing_changed');assert.equal(changed.data,undefined)
  const split=await root(two,{...draft,title:'',comment:draft.title+'\n\n'+draft.comment},key,true);assert.equal(split.code,'filing_changed')
  assert.equal((await root(two,{...draft,productId:b.id},key)).code,'filing_changed')
  assert.equal((await root(one,draft,key,true)).code,'filing_not_found')
  const duplicate=await root(two,draft,randomUUID());assert.equal(duplicate.code,'review_exists');assert.equal(await db.reviews.count(),2);assert.equal((await db.products.findUniqueOrThrow({where:{id:a.id}})).reviewCount,2)
  assert.deepEqual([(await mine(two)).data.id,(await mine(one)).data.id],[original.id,old.data.id])
  assert.equal(await db.rootReviewFilingReceipts.count(),1)
  await db.reviews.update({where:{id:original.id},data:{comment:'Independently changed current text'}})
  await db.products.update({where:{id:a.id},data:{isActive:false}})
  assert.equal((await mine(two)).data.comment,'Independently changed current text');assert.deepEqual((await root(two,draft,key,true)).data,original)
  assert.equal((await db.reviews.findUniqueOrThrow({where:{id:original.id}})).comment,'Independently changed current text')
  assert.equal(await db.rootReviewFilingReceipts.count(),1)
  const shipment=await db.orders.create({data:{buyerId:two.user.id,orderNumber:'LOCAL-'+randomUUID(),totalAmount:12,subOrders:{create:{supplierId:supplier.id,subtotal:12,status:'delivered',items:{create:{productId:b.id,quantity:1,unitPrice:12,totalPrice:12}}}}}})
  const deliveryKey=randomUUID(),deliveredDraft={...draft,productId:b.id}
  const delivered=await call(two.token,'/api/reviews','POST',deliveredDraft,deliveryKey,alternate.origin)
  assert.equal(delivered.status,201,JSON.stringify(delivered));assert.equal(delivered.data.verifiedPurchase,true)
  await db.subOrders.updateMany({where:{orderId:shipment.id},data:{status:'shipped'}})
  const recovered=await root(two,deliveredDraft,deliveryKey,true);assert.equal(recovered.data.verifiedPurchase,true);assert.deepEqual(recovered.data,delivered.data)
  console.log('PASS original true purchase verification recovered even after disposable shipment status changed; no recomputation from current state.')
  console.log('PASS two independent buyers, existing unkeyed root, first-read no write, concurrent exact filing one 201 + one 200, exact title/comment/durability split, integer-only rating, no cross-product substitution, immutable receipt vs changed current row, same stored verification.')
 }
}finally{await db.$disconnect()}
