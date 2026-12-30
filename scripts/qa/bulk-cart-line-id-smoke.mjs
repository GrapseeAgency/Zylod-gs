import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { PrismaClient } from '@prisma/client'

const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'), file=(process.env.DATABASE_URL??'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Fresh disposable loopback catalog required')
const db=new PrismaClient()
async function request(token,path,body,origin=base.origin,extra={}){
 const resp=await fetch(origin+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})})
 return {status:resp.status,...await resp.json()}
}
async function createAccount(role){
 const r=await request(null,'/api/auth/register',{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),userType:role,authProvider:'email',fullName:'Local cotton buyer',businessName:'Local supplier'})
 assert.equal(r.status,201);return r
}


const mode=process.env.QA_CART_ID_MODE??'new'
const email='cart-line-fixture@example.invalid', password='Disposable-Fixture!93'
try{
 const login=mode==='history'?await request(null,'/api/auth/login',{email,password}):await request(null,'/api/auth/register',{email,password,userType:'buyer',authProvider:'email',fullName:'Local receiving desk'})
 const token=login.token;assert(token)
 const submit=(items,k,read=false)=>request(token,'/api/cart/bulk',{items,...(read?{recoverOnly:true}:{})},base.origin,{'Idempotency-Key':k})
 if(mode==='history'){
  const old=await db.cartBulkAddReceipts.findFirstOrThrow(),p=await db.products.findFirstOrThrow({include:{variants:true}}),v=p.variants.find(x=>x.variantValue==='Blue')
  const snapshot=old.resultsJson, prior=JSON.parse(snapshot);assert.equal(prior[0].cartItemId,undefined)
  const replay=await submit([{productId:p.id,variantId:v.id,quantity:1}],old.operationKey,true)
  assert.equal(replay.status,200);assert.equal(replay.replayed,true);assert.deepEqual(replay.results,prior);assert.equal(replay.results[0].cartItemId,undefined)
  assert.equal((await db.cartBulkAddReceipts.findFirstOrThrow()).resultsJson,snapshot)
  console.log('PASS original ticket created by the pre-ID handler replays byte-for-byte without filling its missing cart-item ID from today’s matching row.')
 }else{
  assert.equal(await db.products.count(),0)
  const seller=await createAccount('supplier'),sup=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}}),cat=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}})
  const p=await db.products.create({data:{name:'Cotton options',sku:'COT',slug:randomUUID(),description:'Synthetic textile',supplierId:sup.id,categoryId:cat.id,moq:1,stockQuantity:20,unit:'pcs',bundleSize:12,basePrice:18,isActive:true,isApproved:true,variants:{create:['Blue','Teal'].map(v=>({variantName:'Colour',variantValue:v,sku:v.toUpperCase(),stockQuantity:10}))}},include:{variants:true}})
  const [a,b]=['Blue','Teal'].map(n=>p.variants.find(x=>x.variantValue===n)),items=[{productId:p.id,variantId:a.id,quantity:1}],key=randomUUID(),first=await submit(items,key)
  assert.equal(first.status,200,JSON.stringify(first));const getRow=v=>db.cartItems.findFirstOrThrow({where:{productId:p.id,variantId:v.id}})
  const original=await getRow(a)
  if(mode==='before'){assert.equal(first.results[0].cartItemId,undefined);console.log('BASELINE: committed bulk add returned product and option IDs but no cart-item ID; pre-change receipt retained for upgrade proof.')}
  else{
   assert.equal(first.results[0].cartItemId,original.id)
   const differentKey=randomUUID(),many=[...items,{productId:p.id,variantId:b.id,quantity:2},{productId:p.id,variantId:b.id,quantity:50}]
   const mixed=await submit(many,differentKey),teal=await getRow(b)
   assert.deepEqual(mixed.results.map(x=>[x.status,x.cartItemId]),[['merged',original.id],['added',teal.id],['rejected',undefined]])
   assert.notEqual(original.id,teal.id)
   await db.cartItems.delete({where:{id:original.id}})
   const replacement=await submit(items,randomUUID()),current=await getRow(a);assert.notEqual(current.id,original.id);assert.equal(replacement.results[0].cartItemId,current.id)
   const recovered=await submit(many,differentKey,true);assert.equal(recovered.replayed,true);assert.deepEqual(recovered.results,mixed.results)
   const old=await submit(items,key,true);assert.equal(old.results[0].cartItemId,original.id);assert.equal(await db.cartItems.count(),2)
   assert.equal(await db.orders.count(),0)
   console.log('PASS real accepted add/merge per-line IDs, separate sibling option, rejected line with no ID, exact original when the former line has been removed and replaced; no order.')
  }
 }
}finally{await db.$disconnect()}
