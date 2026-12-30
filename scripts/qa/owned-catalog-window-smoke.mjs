import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file?.startsWith('/tmp/zylod-owner-catalog-window-')||realpathSync(file)!==file)throw Error('Dedicated disposable owner inventory required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{NextRequest}=await import('next/server')
const {GET:original}=await import('../../src/app/api/supplier/products/route.ts')
try{
 assert.equal(await db.products.count(),0)
 const user=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 const profile=await db.supplierProfiles.create({data:{userId:user.id,companyName:'Local wholesale mill',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 const cat=await db.categories.create({data:{name:'Fixture trims',slug:'qa-owner-trims'}})
 const product=(n)=>({id:'owner-catalog-'+String(n).padStart(3,'0'),supplierId:profile.id,categoryId:cat.id,sku:'STOCK-'+n,name:'Plain trim '+n,description:'Disposable wholesale inventory fixture',slug:'owner-trim-'+n,unit:'pcs',basePrice:4.5,moq:1,stockQuantity:30,isActive:true,isApproved:true,createdAt:new Date(n>=3?1712221111111:1710000000000)})
 const records=Array.from({length:106},(_,i)=>product(i+1));Object.assign(records[0],{name:'Old jacquard',sku:'পুরনো-তাঁত-01',bundleSize:12,basePrice:74.5,isApproved:false});Object.assign(records[1],{name:'Archived twill',isActive:false});Object.assign(records[2],{name:'Foreign base cloth',currency:'USD',basePrice:25.5});Object.assign(records[3],{name:'No stock linen',stockQuantity:0})
 await db.products.createMany({data:records})
 await db.productVariants.create({data:{productId:records[0].id,variantName:'Finish',variantValue:'Matte',sku:'নীল-চেক-০১',stockQuantity:30}})
 const token=await createSession(user.id),base='http://127.0.0.1'
 async function read(params,handle){const r=await handle(new NextRequest(base+'/qa?'+new URLSearchParams(params),{headers:{Cookie:'auth-token='+token}}));assert.equal(r.status,200);return (await r.json()).data}
 const first=await read({limit:'100'},original);assert.equal(first.items.length,100);assert.equal(first.total,106);assert(!first.items.some(p=>p.id===records[0].id))
 assert.equal((await read({search:'নীল-চেক-০১'},original)).total,0)
 const dir=mkdtempSync('/tmp/zylod-owner-window-browser-')
 writeFileSync(dir+'/fixture.json',JSON.stringify({token,uid:user.id,owner:profile.id,pid:records[0].id}),{mode:0o600})
 console.log('Synthetic owner catalog fixture: '+dir)
 if(process.env.ZYLOD_BASELINE==='1')process.exitCode=0
 else{
  const {GET}=await import('../../src/app/api/supplier/products/catalog-window/route.ts')
  const page=await read({},GET);assert.equal(page.total,106);assert.equal(page.items.length,20)
  let window=page,ids=[]
  do{ids.push(...window.items.map(x=>x.id));window=window.nextCursor?await read({after:window.nextCursor},GET):null}while(window)
  assert.equal(ids.length,106);assert.equal(new Set(ids).size,106);assert.equal(ids.at(-1),records[0].id)
  assert.equal((await read({q:'নীল-চেক-০১'},GET)).items[0].variants[0].sku,'নীল-চেক-০১')
  assert.equal((await read({status:'pending',q:'পুরনো-তাঁত'},GET)).items[0].id,records[0].id)
  assert.equal((await read({status:'approved',q:'নীল-চেক'},GET)).total,0)
  assert.equal((await read({status:'inactive'},GET)).items[0].id,records[1].id)
  assert.equal((await read({status:'out_of_stock'},GET)).items[0].id,records[3].id)
  const next=await read({after:page.nextCursor},GET)
  await db.products.delete({where:{id:page.items.at(-1).id}})
  const after=await read({after:page.nextCursor},GET)
  assert.deepEqual(next.items.map(x=>x.id),after.items.map(x=>x.id));assert.equal(after.total,105)
  assert.equal(await db.orders.count(),0);assert.equal(await db.groupBuyCampaigns.count(),0)
  console.log('PASS 106 owner listings, 6 stable pages, 104 tied timestamps, removed cursor, option/listing SKU, four moderation states, no live programs')
 }
}finally{await db.$disconnect()}
