import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { PrismaClient } from '@prisma/client'

const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'), file=(process.env.DATABASE_URL??'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Fresh disposable loopback catalog required')
const db=new PrismaClient(), before=process.env.QA_REVIEW_VISIBILITY_BEFORE==='1'
async function request(token,path,body,origin=base.origin,extra={}){
 const resp=await fetch(origin+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})})
 return {status:resp.status,...await resp.json()}
}
async function createAccount(role){
 const r=await request(null,'/api/auth/register',{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),userType:role,authProvider:'email',fullName:'Local cotton buyer',businessName:'Local supplier'})
 assert.equal(r.status,201);return r
}


try {
 assert.equal(await db.products.count(),0)
 const [buyer,seller]=await Promise.all([createAccount('buyer'),createAccount('supplier')])
 const supplier=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}}),category=await db.categories.create({data:{name:'Cotton',slug:randomUUID()}})
 const product=await db.products.create({data:{name:'Wholesale cotton rolls',sku:randomUUID(),slug:randomUUID(),description:'Synthetic warehouse',supplierId:supplier.id,categoryId:category.id,basePrice:12,stockQuantity:12,unit:'roll',moq:1,isApproved:true,isActive:true}})
 const id=product.id, productUrl='/api/products/'+id,archive=productUrl+'/reviews',compact='/api/reviews?productId='+id,mine=compact+'&view=mine'
 const draft={productId:id,rating:4,title:'প্যাক',comment:'কার্টন ঠিক ছিল।',durability:'',images:[]},key=randomUUID()
 const filed=await request(buyer.token,'/api/reviews',draft,base.origin,{'Idempotency-Key':key})
 assert.equal(filed.status,201);const original=filed.data
 const [pdp,full,list]=await Promise.all([productUrl,archive,compact].map(p=>request(null,p)))
 assert.deepEqual([pdp.status,full.data.reviews[0].id,list.data[0].id],[200,original.id,original.id])
 const beforeRows=await db.reviews.findMany({where:{productId:id}})
 await db.products.update({where:{id},data:{isApproved:false}})
 if(before){
  assert.equal((await request(null,productUrl)).status,404)
  assert.equal((await request(null,archive)).data.reviews[0].id,original.id)
  assert.equal((await request(null,compact)).data[0].id,original.id)
  console.log('BASELINE: withdrawn ordinary product returned 404, but both public review windows kept presenting its former review.')
 }else{
  for(const publication of [{isActive:true,isApproved:false},{isActive:false,isApproved:true}]){
   await db.products.update({where:{id},data:publication})
   for(const path of [productUrl,archive,compact]){
    assert.equal((await request(null,path)).status,404)
    assert.equal((await request(buyer.token,path)).status,404)
    assert.equal((await request(seller.token,path)).status,200)
   }
   assert.equal((await request(buyer.token,mine)).data.id,original.id)
   const receipt=await request(buyer.token,'/api/reviews',{...draft,recoverOnly:true},base.origin,{'Idempotency-Key':key})
   assert.equal(receipt.status,200);assert.deepEqual(receipt.data,original)
  }
  await db.products.update({where:{id},data:{isActive:true,isApproved:true}})
  assert.equal((await request(null,archive)).data.reviews[0].id,original.id)
  assert.equal((await request(null,compact)).data[0].id,original.id)
  assert.deepEqual(await db.reviews.findMany({where:{productId:id}}),beforeRows)
  console.log('PASS both review windows follow the actual listing through active, unapproved, inactive and republished states; supplier preview and buyer’s own historical root/keyed receipt remain distinct; original review unchanged.')
 }
}finally{await db.$disconnect()}
