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
 const approve=()=>call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'})
 assert.equal((await approve()).status,409)
 assert.equal((await upload(supplier.token,'nid_front',Buffer.from('not an image'))).status,400)
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const up=await upload(supplier.token,type);assert.equal(up.status,201)
  const doc=up.data.data
  assert.match(doc.fileUrl,/^\/api\/supplier\/verification\/[^/]+\/file$/)
  assert.equal((await call('',doc.fileUrl)).status,401)
  assert.equal((await call(other.token,doc.fileUrl)).status,404)
  const own=await call(supplier.token,doc.fileUrl);assert.equal(own.status,200);assert.equal(own.response.headers.get('cache-control'),'private, no-store')
  const read=await call(admin.token,doc.fileUrl);assert.equal(read.status,200);assert.deepEqual(Buffer.from(await read.response.arrayBuffer()),png)
  assert.equal((await call(supplier.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})).status,401)
  assert.equal((await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})).status,200)
 }
 assert.equal((await approve()).status,200)
 assert.equal((await db.supplierProfiles.findUnique({where:{id:profile.id}})).verificationStatus,'approved')
 const reup=await upload(supplier.token,'nid_front');assert.equal(reup.status,201)
 assert.equal((await db.supplierProfiles.findUnique({where:{id:profile.id}})).verificationStatus,'under_review')
 assert.equal((await approve()).status,409)
 assert.equal((await call(admin.token,'/api/supplier/verification/'+reup.data.data.id,'PATCH',{status:'verified'})).status,200)
 assert.equal((await approve()).status,200)
 assert.equal((await call(supplier.token,'/api/supplier/verification/'+reup.data.data.id,'DELETE')).status,200)
 assert.equal((await db.supplierProfiles.findUnique({where:{id:profile.id}})).verificationStatus,'under_review')
 assert.equal((await call(admin.token,reup.data.data.fileUrl)).status,404)
 assert.equal((await call(admin.token,'/api/uploads/kyc','POST',{})).status,410)
 assert.equal((await fetch(base+'/uploads/kyc/nonexistent.png')).status,404)
 console.log('PASS private KYC, role checks, current document approval and revocation')
}finally{await db.$disconnect()}
