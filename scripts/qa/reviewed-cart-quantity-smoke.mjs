import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { PrismaClient } from '@prisma/client'

const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'), file=(process.env.DATABASE_URL??'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Fresh disposable loopback catalog required')
const db=new PrismaClient(), baseline=process.env.QA_CART_QUANTITY_BASELINE==='1'
async function request(token,path,body,origin=base.origin,extra={}){
 const resp=await fetch(origin+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})})
 return {status:resp.status,...await resp.json()}
}
async function createAccount(role){
 const r=await request(null,'/api/auth/register',{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),userType:role,authProvider:'email',fullName:'Local cotton buyer',businessName:'Local supplier'})
 assert.equal(r.status,201);return r
}


try{
 assert.equal(await db.products.count(),0)
 const [buyer,other,seller]=await Promise.all([createAccount('buyer'),createAccount('buyer'),createAccount('supplier')])
 const sup=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}}),cat=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}})
 const p=await db.products.create({data:{name:'Woven cotton',sku:'BOLT',slug:randomUUID(),description:'Synthetic supplier listing',supplierId:sup.id,categoryId:cat.id,unit:'pcs',bundleSize:12,currency:'BDT',stockQuantity:12,moq:1,maxOrderQty:12,basePrice:10,isApproved:true,isActive:true,
  priceTiers:{create:[{minQty:2,maxQty:4,pricePerUnit:8.50},{minQty:5,maxQty:12,pricePerUnit:6.75}]},variants:{create:{variantName:'Shade',variantValue:'Blue',sku:'WOVEN-BLUE',stockQuantity:12}}},include:{variants:true,priceTiers:true}})
 const variant=p.variants[0],added=await request(buyer.token,'/api/cart',{productId:p.id,variantId:variant.id,quantity:1});assert([200,201].includes(added.status),JSON.stringify(added))
 const list=async()=>(await request(buyer.token,'/api/cart')).data.suppliers[0].items[0],initial=await list(),item=initial.id,path='/api/cart/'+item+'/quantity-filings'
 const by=(n)=>request(buyer.token,path+'?quantity='+encodeURIComponent(n))
 const actual=async()=>(await db.cartItems.findUniqueOrThrow({where:{id:item}})).quantity
 const legacy=async n=>{const r=await fetch(base.origin+'/api/cart/'+item,{method:'PUT',headers:{Authorization:'Bearer '+buyer.token,'Content-Type':'application/json'},body:JSON.stringify({quantity:n})});return r.status}
 const setPack=n=>db.products.update({where:{id:p.id},data:{bundleSize:n}})
 if(baseline){await setPack(24);assert.equal(await legacy(2),200);assert.equal(await actual(),2);console.log('Legacy quantity-only update accepts 2 of today’s 24-piece pack after a 12-piece pack was reviewed; no field in that old call communicates the preceding choice.')}
 else{
  const peer=new URL(process.env.QA_OTHER_BASE??base.origin)
  if(peer.protocol!=='http:'||!['127.0.0.1','localhost'].includes(peer.hostname)||peer.pathname!=='/'||peer.username||peer.password||peer.search||peer.hash)throw Error('Loopback peer required')
  const file=(draft,key,read=false,actor=buyer,origin=base.origin)=>request(actor.token,path,{...draft,...(read?{recoverOnly:true}:{})},origin,{'Idempotency-Key':key})
  const quote=await by(2);assert.equal(quote.status,200);assert.equal(quote.data.reviewedLineRevision,initial.reviewedLineRevision)
  const draft=q=>({expectedLineRevision:q.reviewedLineRevision,expectedQuantity:String(q.previousQuantity),quantity:q.quantity,expectedUnitPrice:q.unitPrice,currency:'BDT'})
  const body=draft(quote.data),key=randomUUID()
  assert.deepEqual([quote.data.bundleSize,quote.data.variantSku,quote.data.previousUnitPrice,quote.data.unitPrice,quote.data.lineGoodsAmount],[12,'WOVEN-BLUE',10,8.5,17])
  assert.equal((await file(body,key,true)).code,'filing_not_found')
  const assertChanged=async()=>{const r=await file(body,key);assert.equal(r.status,409,JSON.stringify(r));assert.equal(r.code,'cart_line_changed');assert.equal(await actual(),1)}
  await setPack(24);await assertChanged();await setPack(12)
  await db.productVariants.update({where:{id:variant.id},data:{sku:'WOVEN-SKY',variantValue:'Sky'}});await assertChanged()
  await db.productVariants.update({where:{id:variant.id},data:{sku:'WOVEN-BLUE',variantValue:'Blue'}})
  const tier=p.priceTiers.find(t=>t.minQty===2)
  await db.productPriceTiers.update({where:{id:tier.id},data:{pricePerUnit:9}});await assertChanged()
  await db.productPriceTiers.update({where:{id:tier.id},data:{pricePerUnit:8.5}})
  await db.productVariants.update({where:{id:variant.id},data:{stockQuantity:1}});await assertChanged();assert.equal((await by(2)).code,'insufficient_stock')
  await db.productVariants.update({where:{id:variant.id},data:{stockQuantity:12}})
  assert.equal((await file({...body,expectedQuantity:'3'},key)).code,'cart_line_changed');assert.equal((await file({...body,expectedUnitPrice:9},key)).code,'cart_line_changed')
  assert.equal((await file({...body,quantity:'1.001'},key)).status,400)
  const twin=await Promise.all([file(body,key),file(body,key,false,buyer,peer.origin)]);assert(twin.every(r=>r.status===200));assert.deepEqual(twin.map(r=>r.replayed).sort(),[false,true]);assert.deepEqual(twin[0].data,twin[1].data)
  assert.equal(await actual(),2);assert.equal(twin[0].data.cartItemId,item)
  assert.equal(await db.auditLogs.count({where:{entityId:item,action:'cart_quantity_filed'}}),1)
  assert.equal((await file(body,key,true,other)).code,'filing_not_found');assert.equal((await file({...body,quantity:3},key,true)).code,'filing_changed')
  assert.equal(await legacy(3),200);assert.equal((await file(body,randomUUID())).code,'cart_line_changed')
  assert.deepEqual((await file(body,key,true)).data,twin[0].data);assert.equal(await actual(),3)
  const fractional=await by('2.25');assert.equal(fractional.data.lineGoodsAmount,19.125)
  const result=await file(draft(fractional.data),randomUUID());assert.equal(result.status,200);assert.equal(await actual(),2.25)
  await db.products.update({where:{id:p.id},data:{currency:'USD'}})
  assert.equal((await list()).reviewedLineRevision,undefined);assert.equal((await by(2)).code,'UNSUPPORTED_CURRENCY')
  await db.cartItems.delete({where:{id:item}});assert.deepEqual((await file(body,key,true)).data,twin[0].data)
  assert.equal(await db.cartItems.count(),0);assert.equal(await db.orders.count(),0)
  console.log('PASS scoped read-only quote, exact 12-piece option, drift in pack/SKU/option/tier/stock/prior quantity, understock and USD, fractional target and price; identical independent filings one immutable change + one audit; original receipt after later edit/removal, no order or stock reservation.')
 }
}finally{await db.$disconnect()}
