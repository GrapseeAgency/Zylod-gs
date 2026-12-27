// Actual seller listing creation receipt, exact child identities, moderation and media. Synthetic disposable data only.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
import {realpathSync,readFileSync} from 'node:fs'
import {join,dirname,isAbsolute,resolve} from 'node:path'
const baseUrl=new URL(process.env.QA_BASE??'http://127.0.0.1:3147'),base=baseUrl.origin,dbpath=process.env.DATABASE_URL??''
if(!dbpath.startsWith('file:/'))throw Error('Disposable SQLite required')
const file=realpathSync(dbpath.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp',mediaDir=process.env.PRODUCT_MEDIA_UPLOAD_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||dbpath!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(mediaDir)||!resolve(mediaDir).startsWith(dirname(file)+'/')||realpathSync(mediaDir)!==mediaDir||baseUrl.protocol!=='http:'||!['127.0.0.1','localhost'].includes(baseUrl.hostname)||baseUrl.pathname!=='/'||baseUrl.username||baseUrl.password||baseUrl.search||baseUrl.hash)throw Error('Disposable SQLite/product media and loopback only')
const db=new PrismaClient(),tag=randomUUID().slice(0,8)
let checks=0
async function request(token,path,method='GET',body,headers={}){
 const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;return {status:r.status,json:await r.json()}
}
async function call(token,path,method='GET',body,expect=200,headers={}){const r=await request(token,path,method,body,headers);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.json));return r.json}
const reg=(role,i)=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic listing create',businessName:'Synthetic '+i,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
try{
 const admin=await reg('admin',0),seller=await reg('supplier',1)
 const owner=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const categoryId=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic create category '+tag,isActive:true},201)).data.id
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 const form=new FormData();form.append('file',new Blob([png],{type:'image/png'}),'local-synthetic.png')
 const media=await call(seller.token,'/api/uploads/product-media','POST',form,200)
 const url=media.url;assert(typeof url==='string'&&url.startsWith('/uploads/products/'))
 assert.deepEqual(readFileSync(join(process.env.PRODUCT_MEDIA_UPLOAD_DIR,url.split('/').pop())),png)
 const payload={name:'Synthetic actual listing '+tag,description:'Disposable listing creation fixture',categoryId,unit:'pcs',bundleSize:25,moq:1.25,basePrice:20.5,stockQuantity:4,sku:'fixture-'+tag,images:[{imageUrl:url,sortOrder:0}],priceTiers:[{minQty:2,maxQty:3,pricePerUnit:18.25}],variants:[{variantName:'Size',variantValue:'A',stockQuantity:1.25,sku:'fixture-a-'+tag},{variantName:'Size',variantValue:'B',stockQuantity:2.75,priceOverride:21.25}],videos:[{url:'https://example.invalid/synthetic-video',title:'Synthetic link',sortOrder:0}]}
 const path='/api/supplier/products',key=randomUUID(),headers={'Idempotency-Key':key}
 const results=await Promise.all([request(seller.token,path,'POST',payload,headers),request(seller.token,path,'POST',payload,headers)])
 assert.deepEqual(results.map(r=>r.status).sort((a,b)=>a-b),[200,201]);const first=results.find(r=>r.status===201).json,second=results.find(r=>r.status===200).json
 assert.equal(first.replayed,false);assert.equal(second.replayed,true);assert.deepEqual(second.data,first.data)
 const created=first.data,id=created.id
 assert.equal(created.isApproved,false);assert.equal(created.isActive,true);assert.equal(created.bundleSize,25);assert.equal(created.moq,1.25);assert.equal(created.stockQuantity,4)
 assert.equal(created.images.length,1);assert.equal(created.thumbnailUrl,url);assert.equal(created.images[0].imageUrl,url)
 assert.equal(created.videos.length,1);assert.equal(created.videos[0].videoUrl,payload.videos[0].url);assert.equal(created.priceTiers[0].pricePerUnit,18.25)
 assert.equal(created.variants.length,2);assert.equal(created.variants.find(v=>v.variantValue==='A').stockQuantity,1.25);assert.equal(created.variants.find(v=>v.variantValue==='B').priceOverride,21.25)
 assert.equal(await db.products.count({where:{supplierId:owner.id}}),1)
 assert.equal(await db.auditLogs.count({where:{actorId:seller.user.id,action:'product_created'}}),1)
 assert.equal((await call(seller.token,path,'POST',{...payload,basePrice:20.75},409,headers)).code,'PRODUCT_CREATE_INTENT_CONFLICT')
 assert.equal(await db.products.count({where:{supplierId:owner.id}}),1)
 const edited=(await call(seller.token,path+'/'+id,'PATCH',{...payload,expectedInventoryRevision:created.inventoryRevision,expectedUpdatedAt:created.updatedAt,name:'Renamed synthetic listing '+tag,basePrice:20.75,variants:created.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,sku:v.sku??undefined,stockQuantity:v.stockQuantity,priceOverride:v.priceOverride}))})).data
 assert.equal(edited.basePrice,20.75);assert.notEqual(edited.name,created.name);assert.deepEqual(edited.variants.map(v=>v.id).sort(),created.variants.map(v=>v.id).sort())
 const historical=await call(seller.token,path,'POST',payload,200,headers)
 assert.equal(historical.replayed,true);assert.deepEqual(historical.data,created)
 assert.equal((await call(seller.token,path+'/'+id)).data.name,edited.name)
 // The existing ordinary listing can be intentionally created anew with a
 // fresh key. Legacy clients' unkeyed creates also remain separate requests.
 const deliberate=(await call(seller.token,path,'POST',payload,201,{'Idempotency-Key':randomUUID()})).data
 const unkeyed1=(await call(seller.token,path,'POST',payload,201)).data,unkeyed2=(await call(seller.token,path,'POST',payload,201)).data
 const listingIds=new Set([id,deliberate.id,unkeyed1.id,unkeyed2.id]);assert.equal(listingIds.size,4)
 assert.equal(await db.products.count({where:{supplierId:owner.id}}),4)
 assert.equal(await db.sellerProductCreateReceipts.count({where:{supplierId:owner.id}}),2)
 assert.equal(await db.auditLogs.count({where:{actorId:seller.user.id,action:'product_created'}}),4)
 const invalidKey=randomUUID()
 await call(seller.token,path,'POST',{...payload,categoryId:'missing-synthetic-category'},400,{'Idempotency-Key':invalidKey})
 assert.equal(await db.sellerProductCreateReceipts.count({where:{supplierId:owner.id}}),2)
 assert.equal(await db.products.count({where:{supplierId:owner.id}}),4)
 const other=await reg('supplier',2),otherOwner=await db.supplierProfiles.findUniqueOrThrow({where:{userId:other.user.id}})
 const independent=(await call(other.token,path,'POST',{...payload,images:[],videos:[]},201,headers)).data
 assert.notEqual(independent.id,id);assert.equal(independent.supplierId,otherOwner.id)
 assert.equal(await db.sellerProductCreateReceipts.count({where:{requestKey:key}}),2)
 const ownerList=(await call(seller.token,path)).data.items;assert.equal(ownerList.length,4);assert(ownerList.every(x=>x.supplierId===owner.id&&x.isApproved===false))
 assert.equal(await db.productVariants.count({where:{productId:{in:[...listingIds]}}}),8)
 assert.equal(await db.productImages.count({where:{productId:{in:[...listingIds]}}}),4)
 assert.equal(await db.productVideos.count({where:{productId:{in:[...listingIds]}}}),4)
 assert.equal(await db.productPriceTiers.count({where:{productId:{in:[...listingIds]}}}),4)
 assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 console.log('PASS exact listing creation intent: '+checks+' actual HTTP checks, one creation/child identity for concurrent retry, later original receipt despite real current metadata change, changed intent refused, explicit and unkeyed new creates retained, scoped supplier receipt, actual uploaded PNG/variant/tier/video link/pack and moderation/audit exact; no order or payment')
}finally{await db.$disconnect()}
