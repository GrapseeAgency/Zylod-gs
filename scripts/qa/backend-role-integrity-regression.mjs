/** Role and ownership checks. Only synthetic disposable loopback fixtures. */
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {resolve,dirname,isAbsolute} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {PrismaClient} from '@prisma/client'
import bcrypt from 'bcryptjs'
const configured=process.env.DATABASE_URL??''
if(!configured.startsWith('file:/'))throw Error('Absolute disposable DATABASE_URL required')
const path=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3202')
if(process.env.ZYLOD_DISPOSABLE_ROLE_TEST!=='1'||configured!=='file:'+path||!path.startsWith(root+'/')||
 !isAbsolute(process.env.KYC_PRIVATE_DIR??'')||!resolve(process.env.KYC_PRIVATE_DIR).startsWith(dirname(path)+'/')||
 base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable local fixture only')
const db=new DatabaseSync(path,{readOnly:true});db.exec('PRAGMA busy_timeout=10000')
const sql=(q,...args)=>db.prepare(q).get(...args)
const p=new PrismaClient(),password=randomUUID()+'-Local-Aa1!',email=()=>randomUUID()+'@example.invalid'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
let passes=0
async function req(token,path,body,method=body?'POST':'GET',extra={}){
 const r=await fetch(base.origin+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{}),...extra},body:body?JSON.stringify(body):undefined})
 return {status:r.status,body:await r.json()}
}
async function call(token,path,body,method,expected=[200,201],extra={}){
 const r=await req(token,path,body,method,extra)
 assert(expected.includes(r.status),path+' '+r.status+' '+String(r.body.error??''))
 passes++;return r.body
}
async function user(role){
 const contact=email(),r=await call(null,'/api/auth/register',{userType:role,authProvider:'email',email:contact,password,businessName:'Synthetic role fixture',fullName:'Fixture'})
 return {id:r.user.id,token:r.token,email:contact}
}
try{
 const adminEmail=email()
 const adminUser=await p.users.create({data:{email:adminEmail,userType:'admin',authProvider:'email',passwordHash:await bcrypt.hash(password,12)}})
 const admin=(await call(null,'/api/auth/login',{email:adminEmail,password})).token
 const buyer=await user('buyer'),other=await user('buyer')
 // Synthetic previously-verified contact state; this test does not claim
 // actual OTP delivery or rely on live email or SMS.
 await p.users.update({where:{id:buyer.id},data:{isEmailVerified:true}})
 await call(null,'/api/profile/me',undefined,'GET',[401])
 const initial=(await call(buyer.token,'/api/profile/me')).data
 assert.equal(initial.email,buyer.email);assert.equal(initial.isEmailVerified,true)
 const replacement=email()
 const rejected=await call(buyer.token,'/api/profile/me',{email:replacement,fullName:'Must not persist'},'PATCH',[409])
 assert.equal(rejected.code,'VERIFIED_CONTACT_CHANGE_REQUIRED')
 await call(buyer.token,'/api/profile',{email:replacement,buyerProfile:{fullName:'Must not persist'}},'PUT',[409])
 let identity=sql('SELECT email,isEmailVerified FROM users WHERE id=?',buyer.id)
 assert.equal(identity.email,buyer.email);assert.equal(identity.isEmailVerified,1)
 assert.equal(sql('SELECT fullName FROM buyerProfiles WHERE userId=?',buyer.id).fullName,'Fixture')
 await call(buyer.token,'/api/profile/me',{userType:'admin',isEmailVerified:true},'PATCH',[400])
 await call(buyer.token,'/api/profile/me',{email:buyer.email,phone:'',fullName:'Updated fixture'},'PATCH',[200])
 assert.equal(sql('SELECT fullName FROM buyerProfiles WHERE userId=?',buyer.id).fullName,'Updated fixture')
 await call(buyer.token,'/api/profile',{supplierProfile:{companyName:'Foreign profile'}},'PUT',[403])
 await call(admin,'/api/profile/business',{legalEntityName:'Do not create buyer profile'},'PUT',[403])
 assert.equal(sql('SELECT count(*) n FROM buyerProfiles WHERE userId=?',adminUser.id).n,0)
 // Legitimate synthetic private uploads, reviews and approval before an
 // identity change. No actual merchant/KYC data.
 async function supplier(){
  const s=await user('supplier')
  s.sid=(await p.supplierProfiles.findUniqueOrThrow({where:{userId:s.id}})).id
  s.docs={}
  for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
   const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'synthetic-role.png')
   const up=await fetch(base.origin+'/api/supplier/verification',{method:'POST',headers:{authorization:'Bearer '+s.token},body:f})
   assert.equal(up.status,201);const doc=(await up.json()).data;s.docs[type]=doc
   await call(admin,'/api/supplier/verification/'+doc.id,{status:'verified'},'PATCH')
  }
  await call(admin,'/api/admin/suppliers',{supplierId:s.sid,action:'approve'},'PATCH')
  return s
 }
 const seller=await supplier(),sibling=await supplier()
 const business=(await call(seller.token,'/api/profile/business')).data
 assert.equal(business.industryCategory,null)
 assert(business.documents.every(d=>d.url?.startsWith('/api/supplier/verification/')&&!d.url.includes('private-kyc:')))
 const own=await fetch(base.origin+business.documents[0].url,{headers:{authorization:'Bearer '+seller.token}});assert.equal(own.status,200)
 const foreign=await fetch(base.origin+business.documents[0].url,{headers:{authorization:'Bearer '+sibling.token}});assert.equal(foreign.status,404)
 const buyerDoc=await fetch(base.origin+business.documents[0].url,{headers:{authorization:'Bearer '+buyer.token}});assert([401,403,404].includes(buyerDoc.status))
 const changed=(await call(seller.token,'/api/profile/me',{companyName:'Synthetic legal rename',tradeLicenseNumber:'LOCAL-TRADE-ID'},'PATCH')).data
 assert.equal(changed.supplierProfile.verificationStatus,'under_review')
 assert.equal(sql('SELECT verificationStatus FROM supplierProfiles WHERE id=?',sibling.sid).verificationStatus,'approved')
 for(const type of ['trade_license','tin_certificate','bank_statement'])assert.equal(sql('SELECT status FROM sellerVerificationDocuments WHERE id=?',seller.docs[type].id).status,'pending')
 assert.equal(sql('SELECT status FROM sellerVerificationDocuments WHERE id=?',seller.docs.nid_front.id).status,'verified')
 await call(admin,'/api/admin/suppliers',{supplierId:seller.sid,action:'approve'},'PATCH',[409])
 for(const type of ['trade_license','tin_certificate','bank_statement'])await call(admin,'/api/supplier/verification/'+seller.docs[type].id,{status:'verified'},'PATCH')
 await call(admin,'/api/admin/suppliers',{supplierId:seller.sid,action:'approve'},'PATCH')
 const taxView=(await call(seller.token,'/api/profile/tax')).data
 const amend={ownerId:seller.id,supplierProfileId:seller.sid,expected:taxView.basis,taxId:'১২৩৪৫৬৭৮৯০১২',acceptVerificationReview:true},taxKey=randomUUID()
 const tax=(await call(seller.token,'/api/profile/tax',amend,'PATCH',[201],{'Idempotency-Key':taxKey})).data
 assert.equal(tax.result.masked,'••••9012');assert.equal(tax.effects.issuerVerified,false)
 const ids=sql('SELECT tradeLicenseNumber,tinNumber,verificationStatus FROM supplierProfiles WHERE id=?',seller.sid)
 assert.equal(ids.tradeLicenseNumber,'LOCAL-TRADE-ID');assert.equal(ids.tinNumber,'123456789012');assert.equal(ids.verificationStatus,'under_review')
 await call(seller.token,'/api/profile/tax',{...amend,vatNumber:'Unsupported VAT'},'PATCH',[422],{'Idempotency-Key':randomUUID()})
 assert.deepEqual(sql('SELECT tradeLicenseNumber,tinNumber,verificationStatus FROM supplierProfiles WHERE id=?',seller.sid),ids)
 await call(seller.token,'/api/profile',{supplierProfile:{bankAccountNumber:'LOCAL-FIXTURE-0001',bankName:'Synthetic bank',bankAccountName:'Synthetic holder'}},'PUT')
 assert.equal(sql('SELECT status FROM sellerVerificationDocuments WHERE id=?',seller.docs.bank_statement.id).status,'pending')
 await call(buyer.token,'/api/profile/tax',{taxId:'LOCAL-NON-SUPPLIER'},'PATCH',[403])
 await call(null,'/api/supplier/customization',undefined,'GET',[401])
 await call(buyer.token,'/api/supplier/customization',{},'PATCH',[401])
 await call(seller.token,'/api/supplier/customization',{},'PATCH',[410])
 // Linked handles are caller-owned settings, not OAuth credentials. The
 // compatibility unlink path must never report fabricated success.
 await call(null,'/api/profile/linked-accounts/unused/connect',{},'POST',[401])
 await call(buyer.token,'/api/profile/linked-accounts/unused/connect',{},'POST',[501])
 const pair=await Promise.all([
   req(buyer.token,'/api/profile/linked-accounts',{provider:'instagram',handle:'fixture-a'}),
   req(buyer.token,'/api/profile/linked-accounts',{provider:'whatsapp',handle:'fixture-b'}),
 ])
 for(let i=0;i<pair.length;i++){
   assert([201,409].includes(pair[i].status))
   if(pair[i].status===409)await call(buyer.token,'/api/profile/linked-accounts',i===0?{provider:'instagram',handle:'fixture-a'}:{provider:'whatsapp',handle:'fixture-b'},'POST')
 }
 const accounts=(await call(buyer.token,'/api/profile/linked-accounts')).data.accounts
 assert.equal(accounts.length,2)
 await call(other.token,'/api/profile/linked-accounts/'+accounts[0].id+'/disconnect',undefined,'DELETE',[501])
 assert.deepEqual((await call(buyer.token,'/api/profile/linked-accounts')).data.accounts,accounts)
 await call(buyer.token,'/api/profile/linked-accounts/'+accounts[0].id+'/disconnect',undefined,'DELETE',[501])
 assert.deepEqual((await call(buyer.token,'/api/profile/linked-accounts')).data.accounts,accounts)
 await call(other.token,'/api/profile/linked-accounts/'+accounts[0].id,undefined,'DELETE',[404])
 await call(buyer.token,'/api/profile/linked-accounts/'+accounts[0].id,undefined,'DELETE',[200])
 assert.equal((await call(buyer.token,'/api/profile/linked-accounts')).data.accounts.length,1)
 // Admin reason/status changes revoke credentials atomically. Public lookup
 // cannot reveal private moderation details or account existence/status.
 await call(buyer.token,'/api/admin/users',{userId:other.id,action:'suspend',reason:'Synthetic unauthorized'},'PATCH',[401])
 await call(admin,'/api/admin/users',{userId:adminUser.id,action:'suspend',reason:'Synthetic forbidden privileged change'},'PATCH',[403])
 await call(admin,'/api/admin/users',{userId:other.id,action:'suspend'},'PATCH',[422])
 const moderated=(await call(admin,'/api/admin/users',{userId:other.id,action:'suspend',reason:'Synthetic reviewed moderation reason'},'PATCH')).data
 assert.equal(moderated.suspensionReason,'Synthetic reviewed moderation reason')
 assert(moderated.suspensionRef)
 await call(other.token,'/api/profile/me',undefined,'GET',[401])
 assert.equal(sql('SELECT count(*) n FROM sessions WHERE userId=?',other.id).n,0)
 const suspended=await call(null,'/api/auth/login',{email:other.email,password},'POST',[403])
 assert.equal(suspended.suspension.reason,'Synthetic reviewed moderation reason')
 for(const contact of [buyer.email,other.email,email()]){
  const denied=await call(null,'/api/auth/account-status?email='+encodeURIComponent(contact),undefined,'GET',[403])
  assert.equal(denied.code,'PRIVATE_ACCOUNT_STATUS');assert.equal(denied.suspension,undefined)
 }
 await call(admin,'/api/admin/users',{userId:other.id,action:'activate'},'PATCH')
 await call(other.token,'/api/profile/me',undefined,'GET',[401])
 other.token=(await call(null,'/api/auth/login',{email:other.email,password})).token
 // Nonempty funds and privileged accounts cannot be stranded by a fake
 // permanent deletion flow; empty buyer deactivation is an atomic real status.
 await p.wallets.create({data:{userId:buyer.id,balance:50,currency:'BDT'}})
 await call(buyer.token,'/api/profile/account',{confirmation:'DELETE'},'DELETE',[409])
 assert.equal(sql('SELECT accountStatus FROM users WHERE id=?',buyer.id).accountStatus,'active')
 await call(admin,'/api/profile/account',{confirmation:'DELETE'},'DELETE',[403])
 const deactivated=await call(other.token,'/api/profile/account',{confirmation:'DELETE',reason:'Synthetic empty account'},'DELETE',[200])
 assert.equal(deactivated.data.permanentDeletion,false);assert.equal(deactivated.data.accountStatus,'suspended')
 assert.equal(sql('SELECT count(*) n FROM sessions WHERE userId=?',other.id).n,0)
 await call(other.token,'/api/profile/me',undefined,'GET',[401])
 // A compatibility endpoint still respects authentication and bounded rate.
 let rateLimited=false
 for(let i=0;i<16;i++){const r=await req(buyer.token,'/api/profile/linked-accounts/unused/connect',{});assert([501,429].includes(r.status));if(r.status===429){rateLimited=true;break}}
 assert.equal(rateLimited,true)
 console.log(JSON.stringify({assertions:passes,immutableVerifiedContact:true,atomicKycReReview:true,truthfulTinMapping:true,privateDocumentScope:true,ownedLinkedHandles:true,moderationCredentialRevocation:true,privateAccountStatus:true,deactivationGuard:true,rateLimit:true}))
}finally{db.close();await p.$disconnect()}
