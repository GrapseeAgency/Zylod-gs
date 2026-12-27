import assert from 'node:assert/strict'
import {PrismaClient} from '@prisma/client'
const base=process.env.QA_BASE??'http://127.0.0.1:3147'
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname)||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1') throw Error('Local disposable DB required')
const db=new PrismaClient()
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
const timestamp=Date.now()
async function register(role,tag){
 const res=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.'+(tag+1)},body:JSON.stringify({userType:role,...(role==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{}),email:role+tag+timestamp+'@example.invalid',authProvider:'email',fullName:'Synthetic local fixture',businessName:'Fixture only',password:'LocalStrong-1234!'})})
 assert.equal(res.status,201)
 return res.json()
}
async function call(token,path,method='GET',json){
 const response=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(json?{'Content-Type':'application/json'}:{})},body:json?JSON.stringify(json):undefined})
 let data
 if(!response.headers.get('content-type')?.startsWith('image/')) data=await response.json().catch(()=>null)
 return {response,status:response.status,data}
}
async function upload(token,type,bytes=png){
 const form=new FormData();form.append('type',type);form.append('file',new Blob([bytes],{type:'image/png'}),'fixture.png')
 const res=await fetch(base+'/api/supplier/verification',{method:'POST',headers:{Authorization:'Bearer '+token},body:form})
 return {status:res.status,data:await res.json()}
}

try{
 const admin=await register('admin',0), supplier=await register('supplier',1), other=await register('supplier',2)
 const profile=await db.supplierProfiles.findUnique({where:{userId:supplier.user.id}})
 const ca=await call(admin.token,'/api/admin/categories','POST',{name:'Fixture stock category '+timestamp,isActive:true})
 assert.equal(ca.status,201);const categoryId=ca.data.data.id
 const product=await call(supplier.token,'/api/supplier/products','POST',{name:'Synthetic two-variant inventory',description:'Synthetic fixture only',categoryId,unit:'pcs',moq:1,basePrice:15,stockQuantity:999,images:[],priceTiers:[],variants:[{variantName:'Color',variantValue:'Red',stockQuantity:5},{variantName:'Color',variantValue:'Blue',stockQuantity:7}]})
 assert.equal(product.status,201,JSON.stringify(product.data));const p=product.data.data;assert.equal(p.stockQuantity,12)
 const red=p.variants.find(v=>v.variantValue==='Red')
 const adjust=(token,updates)=>call(token,'/api/supplier/inventory','PATCH',{updates})
 assert.equal((await adjust(other.token,[{variantId:red.id,delta:10}])).status,404)
 assert.equal((await adjust(supplier.token,[{productId:p.id,newQuantity:99}])).status,409)
 assert.equal((await adjust(supplier.token,[{variantId:red.id,delta:2},{variantId:red.id,delta:1}])).status,200)
 assert.equal((await db.productVariants.findUnique({where:{id:red.id}})).stockQuantity,8)
 assert.equal((await db.products.findUnique({where:{id:p.id}})).stockQuantity,15)
 assert.equal((await adjust(supplier.token,[{variantId:red.id,delta:1},{variantId:red.id,delta:-100}])).status,409)
 assert.equal((await db.products.findUnique({where:{id:p.id}})).stockQuantity,15)
 assert.equal((await adjust(supplier.token,[{productId:p.id,stockAlertThreshold:3}])).status,200)
 const csv=['name,categoryId,unit,moq,basePrice,stockQuantity','"Box, blue",'+categoryId+',box,5,12.50,100','Bundle,'+categoryId+',bundle,2,5,10','Invalid,'+categoryId+',pcs,1,0,5','Missing,'+categoryId+',pcs,1,2,'].join('\n')
 const bulk=await call(supplier.token,'/api/supplier/bulk-upload','POST',{csv,fileName:'synthetic.csv'})
 assert.equal(bulk.status,201,JSON.stringify(bulk.data));assert.equal(bulk.data.data.successCount,2);assert.equal(bulk.data.data.failureCount,2)
 assert.equal(await db.products.count({where:{supplierId:profile.id,isApproved:false,name:'Box, blue'}}),1)
 assert.equal((await call(supplier.token,'/api/supplier/bulk-upload','POST',{csv:'name,categoryId,unit,moq,basePrice,stockQuantity\n"wrong quote'})).status,400)
 const wh=await call(supplier.token,'/api/supplier/warehouses','POST',{name:'Fixture collection location '+timestamp,addressLine1:'Synthetic address',city:'Dhaka',district:'Dhaka'})
 assert.equal(wh.status,201);const wid=wh.data.data.id
 const directory=()=>call('','/api/warehouses?q='+encodeURIComponent(String(timestamp)))
 assert.equal((await directory()).data.count,0)
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
   const up=await upload(supplier.token,type);assert.equal(up.status,201)
   assert.equal((await call(admin.token,'/api/supplier/verification/'+up.data.data.id,'PATCH',{status:'verified'})).status,200)
 }
 assert.equal((await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'})).status,200)
 const shown=await directory();assert.equal(shown.data.count,1);assert.equal(shown.data.data[0].id,wid);assert.equal(shown.data.locationInventoryTracked,false)
 assert.equal((await call(other.token,'/api/supplier/warehouses/'+wid,'PATCH',{isActive:false})).status,404)
 assert.equal((await call(supplier.token,'/api/supplier/warehouses/'+wid,'PATCH',{isActive:false})).status,200)
 assert.equal((await directory()).data.count,0)
 console.log('PASS variant aggregate, owner and atomic stock changes, mixed CSV, and approved active warehouse search')
} finally {await db.$disconnect()}
