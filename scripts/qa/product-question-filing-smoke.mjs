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


try {
  assert.equal(await db.products.count(),0)
  const [buyer,second,seller]=await Promise.all([createAccount('buyer'),createAccount('buyer'),createAccount('supplier')])
  const sup=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}}), cat=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}})
  const item=async name=>db.products.create({data:{name,sku:randomUUID(),slug:randomUUID(),description:'Synthetic cloth',supplierId:sup.id,categoryId:cat.id,basePrice:10,stockQuantity:10,moq:1,unit:'pcs',isActive:true,isApproved:true}})
  const a=await item('Cotton packs'), b=await item('Linen packs'), key=randomUUID(), q='প্রতি কার্টনে কয়টি প্যাক আছে?'
  const alternate=new URL(process.env.QA_OTHER_BASE??base.origin)
  if(alternate.protocol!=='http:'||!['127.0.0.1','localhost'].includes(alternate.hostname)||alternate.pathname!=='/'||alternate.username||alternate.password||alternate.search||alternate.hash)throw Error('Loopback replica required')
  const ask=(actor,product,question,requestKey,recoverOnly=false,origin=base.origin)=>request(actor.token,'/api/products/'+product.id+'/qa/filings',{question,...(recoverOnly?{recoverOnly:true}:{})},origin,requestKey?{'Idempotency-Key':requestKey}:{})
  assert.equal((await ask(buyer,a,q,key,true)).code,'filing_not_found')
  assert.equal((await ask(buyer,a,q,null,true)).status,400)
  assert.equal(await db.productQas.count(),0);assert.equal(await db.notifications.count({where:{relatedEntityId:a.id}}),0)
  const pair=await Promise.all([ask(buyer,a,q,key),ask(buyer,a,q,key,false,alternate.origin)])
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,201],JSON.stringify(pair))
  const first=pair.find(r=>r.status===201), replay=pair.find(r=>r.status===200)
  assert.equal(first.replayed,false);assert.equal(replay.replayed,true)
  assert.deepEqual(first.data,replay.data)
  assert.deepEqual([first.data.productId,first.data.question],[a.id,q])
  const rows=await db.productQas.findMany({where:{productId:a.id}});assert.equal(rows.length,1)
  assert.equal(first.data.askedAt,rows[0].createdAt.toISOString())
  assert.equal(await db.auditLogs.count({where:{entityId:rows[0].id,action:'qa_asked'}}),1)
  const receiptAudit=await db.auditLogs.findFirstOrThrow({where:{entityId:rows[0].id,action:'qa_asked'}})
  assert(!receiptAudit.metadata.includes(q));assert(!receiptAudit.metadata.includes(key))
  assert.equal(await db.notifications.count({where:{relatedEntityId:a.id,userId:seller.user.id}}),1)
  assert.equal((await ask(buyer,a,q+' আরও?',key,true)).code,'filing_changed')
  assert.equal((await ask(buyer,b,q,key,true)).code,'filing_changed')
  assert.equal((await ask(second,a,q,key,true)).code,'filing_not_found')
  const answered=await request(seller.token,'/api/products/'+a.id+'/qa',{qaId:first.data.id,answer:'প্রতি কার্টনে বারো প্যাক।'})
  assert.equal(answered.status,200)
  const distinct=await ask(buyer,a,q,randomUUID())
  assert.equal(distinct.status,201);assert.notEqual(distinct.data.id,first.data.id)
  const current=await request(null,'/api/products/'+a.id+'/qa?view=archive&limit=20');assert.equal(current.total,2)
  await db.products.update({where:{id:a.id},data:{isApproved:false}})
  assert.equal((await request(null,'/api/products/'+a.id+'/qa')).status,404)
  assert.deepEqual((await ask(buyer,a,'  '+q+'  ',key,true)).data,first.data)
  await db.productQas.delete({where:{id:first.data.id}})
  assert.deepEqual((await ask(buyer,a,q,key)).data,first.data)
  assert.equal(await db.productQas.count({where:{productId:a.id}}),1)
  assert.equal(await db.notifications.count({where:{relatedEntityId:a.id,userId:seller.user.id}}),2)
  assert.equal(await db.notifications.count({where:{relatedEntityId:a.id,userId:buyer.user.id}}),1)
  console.log('PASS exact concurrent keyed question across two app processes; one ask, audit and seller notice; first recovery cannot publish; changed draft/product and other buyer cannot substitute; deliberate second key is distinct; historical receipt after answer, withdrawal and row removal is not a republication.')
}finally{await db.$disconnect()}
