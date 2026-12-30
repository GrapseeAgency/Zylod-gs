// Fresh, explicitly disposable SQLite only; prepare a local browser-only buyer.
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file?.startsWith('/tmp/zylod-buyer-rfq-catalog-')||realpathSync(file)!==file)throw Error('Dedicated disposable buyer catalog required')
const {db}=await import('../../src/lib/db.ts'), {NextRequest}=await import('next/server')
const {GET}=await import('../../src/app/api/rfq/catalog/route.ts'),{GET:legacy}=await import('../../src/app/api/products/route.ts')
try{
 assert.equal(await db.products.count(),0,'Start with an empty schema-pushed disposable database')
 async function supplier(name){
  const u=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
  return db.supplierProfiles.create({data:{userId:u.id,companyName:name,nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 }
 const owner=await supplier('Buyer catalog weaving mill'),other=await supplier('Another synthetic mill'),buyer=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
 const cat=await db.categories.create({data:{name:'Fabric',slug:'qa-fabric-'+randomUUID()}})
 const mk=(n,over={})=>({id:'qa-buyer-rfq-'+String(n).padStart(3,'0'),supplierId:owner.id,categoryId:cat.id,name:'Weave '+n,sku:'WEAVE-'+n,description:'Regional procurement fixture',slug:'qa-weave-'+n,unit:'pcs',moq:1,stockQuantity:50,basePrice:7,isActive:true,isApproved:true,createdAt:new Date(1700010000000-n*1000),...over})
 const own=Array.from({length:103},(_,i)=>mk(i+1)),late=own[102];late.bundleSize=12
 const neighbour=mk(104,{supplierId:other.id,sku:'NEIGHBOUR-CUT'})
 await db.products.createMany({data:[...own,neighbour,mk(105,{isApproved:false}),mk(106,{isActive:false})]})
 const varRow=await db.productVariants.create({data:{productId:late.id,variantName:'Surface',variantValue:'Matte',sku:'দূর-নীল-103',stockQuantity:50}})
 async function read(params,handler=GET){
  const r=await handler(new NextRequest('http://127.0.0.1/qa?'+new URLSearchParams(params)));assert.equal(r.status,200);return r.json()
 }
 const old=await read({search:'দূর-নীল-103',limit:'8'},legacy);assert.equal(old.data.length,0)
 assert(!(await read({page:'1',limit:'40'},legacy)).data.some(p=>p.id===late.id))
 let cursor,ids=[];do{const {data:d}=await read(cursor?{after:cursor}:{});assert(d.items.length<=20);ids.push(...d.items.map(x=>x.id));cursor=d.nextCursor}while(cursor)
 assert.deepEqual(ids,[...own,neighbour].map(p=>p.id))
 const byOption=(await read({q:'দূর-নীল-103'})).data.items;assert.equal(byOption.length,1);assert.equal(byOption[0].variants[0].id,varRow.id);assert.equal(byOption[0].bundleSize,12)
 assert.equal((await read({q:'NEIGHBOUR-CUT',supplierId:owner.id})).data.items.length,0)
 assert.equal((await read({q:'NEIGHBOUR-CUT'})).data.items[0].id,neighbour.id)
 const pageTwo=(await read({after:own[19].id})).data;await db.products.delete({where:{id:own[19].id}})
 assert.deepEqual((await read({after:own[19].id})).data,pageTwo)
 const {createSession}=await import('../../src/lib/auth.ts')
 if(process.env.ZYLOD_LOOKUP_BROWSER==='1'){
  const dir=mkdtempSync('/tmp/zylod-buyer-rfq-browser-')
  writeFileSync(dir+'/fixture.json',JSON.stringify({token:await createSession(buyer.id),uid:buyer.id,pid:late.id,vid:varRow.id,trim:own[20].id}),{mode:0o600})
  console.log('Synthetic buyer browser fixture: '+dir)
 }
 console.log('PASS 104 public catalog entries, 6 stable pages, Bangla option SKU, same-supplier scoping, removed cursor and exclusion of unpublished/withdrawn rows')
}finally{await db.$disconnect()}
