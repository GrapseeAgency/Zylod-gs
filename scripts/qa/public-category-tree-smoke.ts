// Real, read-only public routes on a synthetic catalog, including legacy disconnected category records.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'

const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Fresh disposable SQLite and loopback required')
const db=new PrismaClient(),baseline=process.env.QA_CATEGORY_BASELINE==='1'
try{
 assert.equal(await db.categories.count(),0);assert.equal(await db.products.count(),0)
 const cat=(name:string,parentId:string|null=null,isActive=true,sortOrder=1)=>db.categories.create({data:{name,slug:randomUUID(),parentId,isActive,sortOrder}})
 const top=await cat('বস্ত্র'),other=await cat('চামড়া');const path=[top]
 for(let depth=1;depth<=8;depth++)path.push(await cat('Textile level '+depth,path[depth-1].id))
 const sibling=await cat('Textile level 1',top.id),off=await cat('Private department',null,false),orphan=await cat('Unpublished branch',off.id),orphanChild=await cat('Hidden leaf',orphan.id)
 const cycle=await cat('Imported detached A'),cycleB=await cat('Imported detached B',cycle.id);await db.categories.update({where:{id:cycle.id},data:{parentId:cycleB.id}})
 const supplier=async(n:string)=>{const user=await db.users.create({data:{authProvider:'email',userType:'supplier'}});return (await db.supplierProfiles.create({data:{userId:user.id,companyName:n,nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})).id}
 const a=await supplier('North'),b=await supplier('South')
 const item=(name:string,categoryId:string,supplierId:string,extra:Record<string,unknown>={})=>db.products.create({data:{name,sku:randomUUID(),slug:randomUUID(),description:'test',supplierId,categoryId,isApproved:true,moq:1,unit:'pcs',basePrice:20,stockQuantity:2,...extra}})
 const deepest=path.at(-1)!
 const goods=[await item('Warp',deepest.id,a),await item('Weft',deepest.id,a),await item('Cotton',deepest.id,b)]
 const direct=await item('Parent stock',top.id,b),outside=await item('Leather',other.id,b)
 await item('Draft',deepest.id,a,{isApproved:false});await item('Withdrawn',deepest.id,b,{isActive:false});await item('Hidden item',orphanChild.id,a)
 const request=async(path:string)=>{const r=await fetch(base.origin+path);return {status:r.status,...await r.json()}}
 const flatten=(nodes:any[])=>{const all=new Map<string,any>(),stack=[...nodes];while(stack.length){const n=stack.pop();assert(!all.has(n.id));all.set(n.id,n);stack.push(...n.children??[])}return all}
 const main=await request('/api/categories'),legacy=await request('/api/categories/tree')
 const nodes=flatten(main.data),tree=flatten(legacy.data);assert.equal(main.status,200);assert.equal(legacy.status,200)
 const list=(q:string)=>request('/api/products?limit=20&'+q)
 const atId=await list('categoryId='+deepest.id)
 if(baseline){assert(!nodes.has(deepest.id));assert(!tree.has(deepest.id));assert(atId.data.some((p:any)=>p.id===outside.id));console.log('BASELINE canonical and legacy trees lose the deep leaf; ID-only catalog filter returns unrelated leather.')}
 else {
  assert.deepEqual(main.data.map((c:any)=>c.id),[top.id,other.id].sort());assert.deepEqual(main.data,legacy.data)
  assert.equal(main.meta.snapshot,'db');assert.equal(legacy.meta.snapshot,'fresh')
  assert.deepEqual([...nodes].map(([id])=>id).sort(),[...path.map(p=>p.id),sibling.id,other.id].sort())
  for(const invalid of [off,orphan,orphanChild,cycle,cycleB])assert(!nodes.has(invalid.id))
  assert.deepEqual(nodes.get(top.id).children.map((x:any)=>x.id),[path[1].id,sibling.id].sort())
  for(const [id,n] of nodes){assert.equal(n.childCount,n.children.length);assert.equal(n.hasChildren,!!n.children.length);assert.deepEqual(n._count,{products:n.productCount,children:n.children.length});if(n.parentId!==null)assert(nodes.get(n.parentId).children.some((c:any)=>c.id===id))}
  assert.deepEqual([nodes.get(top.id).productCount,nodes.get(top.id).supplierCount],[1,1])
  assert.deepEqual([nodes.get(deepest.id).productCount,nodes.get(deepest.id).supplierCount],[3,2]);assert.equal(nodes.get(path[2].id).productCount,0)
  assert.deepEqual(nodes.get(deepest.id).children,[])
  const ids=(j:any)=>{assert.equal(j.status,200);assert.equal(j.pagination.total,j.data.length);return j.data.map((v:any)=>v.id).sort()}
  assert.deepEqual(ids(atId),goods.map(v=>v.id).sort())
  const wanted=[direct.id,...goods.map(v=>v.id)].sort()
  for(const q of ['categoryId='+top.id,'category='+top.slug,'category='+top.slug+'&categoryId='+top.id])assert.deepEqual(ids(await list(q)),wanted)
  for(const q of ['categoryId=missing-category','categoryId='+off.id,'categoryId='+orphan.id,'category='+orphanChild.slug,'categoryId='+cycle.id])assert.deepEqual(ids(await list(q)),[])
  assert.equal((await list('categoryId='+deepest.id+'&category='+other.slug)).status,400)
  console.log('PASS nine levels, stable tied roots and siblings; both trees agree on reachable IDs and direct approved listing/distinct supplier/active child counts.')
  console.log('PASS slug, ID, and matching composite return identical exact descendant stock; unknown/hidden/cycle return empty; mismatched composite returns 400.')
 }
 assert.equal(await db.cartItems.count(),0);assert.equal(await db.orders.count(),0)
}finally{await db.$disconnect()}
