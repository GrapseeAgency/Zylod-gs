// Run with Bun against a disposable, schema-pushed SQLite database. The
// optional local-only handoff lets Chromium use these same synthetic records.
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path?.startsWith('/tmp/zylod-seller-lookup-')||realpathSync(path)!==path)throw Error('Disposable lookup database required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const {GET}=await import('../../src/app/api/supplier/rfqs/offer-catalog/route.ts'),{GET:legacy}=await import('../../src/app/api/supplier/products/route.ts'),{NextRequest}=await import('next/server')
const tag=randomUUID()
try{
  const supplier=async(label)=>{
    const u=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
    const p=await db.supplierProfiles.create({data:{userId:u.id,companyName:label,nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
    return {p,u}
  }
  const [{p,u},{p:neighbour}]=await Promise.all([supplier('Synthetic fabrics'),supplier('Other synthetic catalog')])
  const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email'}}),token=await createSession(u.id)
  const cat=await db.categories.create({data:{name:'Test fabrics',slug:tag}})
  function row(i){return {id:tag+'-'+String(i).padStart(3,'0'),name:'Fabric '+i,sku:'BOLT-'+i,description:'Synthetic lookup fixture',slug:tag+'-'+i,supplierId:p.id,categoryId:cat.id,basePrice:11,unit:'pcs',moq:1,stockQuantity:12,isActive:true,isApproved:true,createdAt:new Date(1700002000000-i*1000)}}
  const rows=Array.from({length:103},(_,i)=>row(i+1)),target=rows.at(-1)
  await db.products.createMany({data:[...rows,{...row(104),isApproved:false},{...row(105),isActive:false},{...row(106),supplierId:neighbour.id}]})
  const v=await db.productVariants.create({data:{productId:target.id,variantName:'Finish',variantValue:'Matte',sku:'LATE-রোল',stockQuantity:12}})
  async function call(params,handler=GET){
    const res=await handler(new NextRequest('http://127.0.0.1/test?'+new URLSearchParams(params),{headers:{Authorization:'Bearer '+token}}))
    const j=await res.json();assert.equal(res.status,200,JSON.stringify(j));return j.data
  }
  assert(!(await call({status:'approved',limit:'40',page:'1'},legacy)).items.some(p=>p.id===target.id))
  assert.equal((await call({status:'approved',search:'LATE-রোল'},legacy)).items.length,0)
  const ids=[];let after
  do {const d=await call(after?{after}:{});assert(d.items.length<=20);ids.push(...d.items.map(r=>r.id));after=d.nextCursor}while(after)
  assert.deepEqual(ids,rows.map(r=>r.id))
  for(const q of ['LATE-রোল','bolt-103','Fabric 103']){
    const d=await call({q,selected:rows[0].id})
    assert.deepEqual(d.items.map(i=>i.id),[target.id]);assert.equal(d.items[0].variants[0].id,v.id)
    assert.deepEqual(d.pinned.map(i=>i.id),[rows[0].id]);assert(!('images'in d.items[0]))
  }
  const last=await call({after:rows[99].id})
  assert.deepEqual(last.items.map(r=>r.id),rows.slice(100).map(r=>r.id))
  await db.products.delete({where:{id:rows[99].id}})
  assert.deepEqual((await call({after:rows[99].id})).items.map(r=>r.id),last.items.map(r=>r.id))
  const filtered=await call([['onlySelected','1'],...([104,105,106].map(i=>['selected',row(i).id]))]);assert.deepEqual(filtered,{items:[],pinned:[],nextCursor:null})
  if(process.env.ZYLOD_LOOKUP_BROWSER==='1'){
    const requests=[]
    for(const width of [320,360,768,1440]){
      const single=await db.rfqRequests.create({data:{buyerId:buyer.id,title:'Local weave '+width,description:'Single exact SKU',unit:'pcs',quantity:2}})
      const basket=await db.rfqRequests.create({data:{buyerId:buyer.id,requestMode:'sourcing-basket',title:'Paired fabric '+width,description:'Two exact options',items:{create:['Main fabric','Trim'].map(productName=>({productName,unit:'pcs',requestedBaseUnit:'pcs',quantity:2}))}}})
      requests.push({width,single:single.id,basket:basket.id})
    }
    const dir=mkdtempSync('/tmp/zylod-seller-lookup-browser-')
    writeFileSync(dir+'/fixture.json',JSON.stringify({token,userId:u.id,pid:target.id,vid:v.id,trim:rows[19].id,requests}),{mode:0o600})
    console.log('Synthetic browser fixture: '+dir)
  }
  assert.equal(await db.orders.count({where:{buyerId:buyer.id}}),0)
  console.log('PASS 103 owned/approved listings across 6 bounded pages, exact base/variant/Bangla SKU, pinned selection isolation, deleted-cursor continuation, no orders.')
}finally{await db.$disconnect()}
