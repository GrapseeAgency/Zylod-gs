import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import { sep } from 'node:path'
import { PrismaClient } from '@prisma/client'

const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'), file=(process.env.DATABASE_URL??'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Fresh disposable loopback catalog required')
const db=new PrismaClient(), baseline=process.env.QA_QUESTION_BASELINE==='1'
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
 const [buyer,seller]=await Promise.all([createAccount('buyer'),createAccount('supplier')])
 const sup=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}}), cat=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}})
 const item=async name=>db.products.create({data:{name,sku:randomUUID(),slug:randomUUID(),description:'Sandbox cotton',supplierId:sup.id,categoryId:cat.id,basePrice:10,stockQuantity:10,moq:1,unit:'pcs',isActive:true,isApproved:true}})
 const a=await item('Cotton packs'),b=await item('Linen packs'), path='/api/products/'+a.id+'/qa',other='/api/products/'+b.id+'/qa'
 const when=new Date('2026-01-01T00:00:00Z')
 await db.productQas.createMany({data:Array.from({length:54},(_,i)=>({productId:a.id,userId:buyer.user.id,id:'fixture-q-'+String(i).padStart(3,'0'),question:'How is pack '+i+' labelled?',createdAt:when}))})
 const large=await request(null,path+'?view=archive&limit=20')
 const legacy=await request(null,path);assert.equal(legacy.status,200);assert.equal(legacy.count,50)
 if(baseline){
  assert.equal(large.data.length,50);assert.equal(large.nextCursor,undefined)
  await db.products.update({where:{id:a.id},data:{isActive:false}})
  const pdp=await request(null,'/api/products/'+a.id),qa=await request(null,path)
  assert.equal(pdp.status,404);assert.equal(qa.status,200);assert.equal(qa.data.length,50)
  console.log('BASELINE: after withdrawal the ordinary PDP is unavailable but its Q&A still displays 50 rows. Archive request ignored its limit and could not reach the remaining four.')
 }else{
  assert.equal(large.status,200);assert.deepEqual([large.count,large.total,large.hasMore,!!large.nextCursor],[20,54,true,true])
  assert.equal((await request(seller.token,path)).canAnswer,true);assert.equal((await request(buyer.token,path)).canAnswer,false)
  assert.equal((await request(null,other+'?view=archive&cursor='+encodeURIComponent(large.nextCursor))).status,400)
  const ids=large.data.map(x=>x.id);await db.productQas.delete({where:{id:ids.at(-1)}})
  const second=await request(null,path+'?view=archive&limit=20&cursor='+encodeURIComponent(large.nextCursor))
  const last=await request(null,path+'?view=archive&limit=20&cursor='+encodeURIComponent(second.nextCursor))
  assert.deepEqual([second.count,second.total,last.count,last.hasMore,last.nextCursor],[20,53,14,false,null])
  assert.equal(new Set([...ids,...second.data.map(x=>x.id),...last.data.map(x=>x.id)]).size,54)
  const filed=await request(buyer.token,path,{question:'Is the outside of each wholesale pack labelled?'})
  assert.equal(filed.status,201,JSON.stringify(filed));assert.equal(await db.notifications.count({where:{userId:seller.user.id,relatedEntityId:a.id}}),1)
  assert.equal(await db.auditLogs.count({where:{action:'qa_asked',entityId:filed.data.id}}),1)
  await db.products.update({where:{id:a.id},data:{isApproved:false}})
  assert.equal((await request(null,path)).status,404);assert.equal((await request(buyer.token,path)).status,404)
  assert.equal((await request(seller.token,path)).canAnswer,true)
  assert.equal((await request(buyer.token,path,{question:'Cannot file while this is withdrawn'})).status,404)
  assert.equal(await db.productQas.count({where:{productId:a.id}}),54)
  await db.products.update({where:{id:a.id},data:{isApproved:true,isActive:false}})
  assert.equal((await request(null,path+'?view=archive')).status,404)
  await db.products.update({where:{id:a.id},data:{isActive:true}})
  const alternate=new URL(process.env.QA_OTHER_BASE??base.origin)
  if(alternate.protocol!=='http:'||!['127.0.0.1','localhost'].includes(alternate.hostname)||alternate.pathname!=='/'||alternate.username||alternate.password||alternate.search||alternate.hash)throw Error('Loopback replica required')
  const replies=await Promise.all([request(seller.token,path,{qaId:filed.data.id,answer:'We label each carton in Bangla.'}),request(seller.token,path,{qaId:filed.data.id,answer:'Each carton carries a printed batch label.'},alternate.origin)])
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409])
  assert.equal(await db.auditLogs.count({where:{action:'qa_answered',entityId:filed.data.id}}),1)
  assert.equal(await db.notifications.count({where:{userId:buyer.user.id,relatedEntityId:a.id}}),1)
  const stored=await db.productQas.findUniqueOrThrow({where:{id:filed.data.id}}),published=await request(null,path+'?view=archive&limit=1')
  assert.equal(published.data[0].answer,stored.answer);assert.equal(published.data[0].answeredAt,stored.answeredAt.toISOString())
  // Simulated accounting availability failure in this disposable fixture only. A 5xx must not leave a created question.
  await db.$executeRawUnsafe("CREATE TRIGGER local_qa_audit_pause BEFORE INSERT ON auditLogs WHEN NEW.action = 'qa_asked' BEGIN SELECT RAISE(ABORT, 'disposable audit unavailable'); END")
  const before=await db.productQas.count(),failure=await request(buyer.token,path,{question:'Does the pack include a batch label?'})
  assert.equal(failure.status,500);assert.equal(await db.productQas.count(),before)
  assert.equal(await db.notifications.count({where:{userId:seller.user.id,relatedEntityId:a.id}}),1)
  console.log('PASS tied-date 54-question archive with removed cursor, product scope, legacy window, inactive/unapproved PDP parity, supplier preview, blocked unpublished ask, durable local notices, one immutable answer across concurrent app processes, rollback on failed audit.')
 }
}finally{await db.$disconnect()}
