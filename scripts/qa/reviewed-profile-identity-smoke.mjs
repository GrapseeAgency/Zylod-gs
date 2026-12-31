import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),origins=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-identity-reviewed-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(origins).size!==2||!origins.every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Fresh loopback-only owner identity fixture')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),token={},api='/api/profile/identity'
const req=async(user,{key,body,server=0,path=api}={})=>{const r=await fetch(origins[server]+path,{method:body?'PATCH':'GET',headers:{...user&&{Authorization:'Bearer '+token[user]},...body&&{'Content-Type':'application/json'},...key&&{'Idempotency-Key':key}},...body&&{body:JSON.stringify(body)}});return {s:r.status,j:await r.json()}}
const ok=(r,s=200)=>{assert.equal(r.s,s,JSON.stringify(r.j));return r.j.data}
const cmd=(ownerId,changes,accept=false)=>({ownerId,changes,acceptSupplierVerificationReview:accept}),one=(f,expected,value)=>({[f]:{expected,value}})
try{assert.equal(await db.users.count(),0)
 for(const [id,type] of [['b','buyer'],['other','buyer'],['s','supplier'],['a','admin'],['legacy','buyer']]){await db.users.create({data:{id,userType:type,authProvider:'email',email:id+'@example.invalid',isEmailVerified:true}});token[id]=await createSession(id)}
 for(const id of ['b','other'])await db.buyerProfiles.create({data:{userId:id,fullName:'আদি নাম',businessName:'আদি প্রতিষ্ঠান',businessType:'retailer'}})
 await db.supplierProfiles.create({data:{id:'sp',userId:'s',companyName:'আদি কারখানা',nidNumber:'test',nidFrontImageUrl:'test',nidBackImageUrl:'test',tradeLicenseNumber:'synthetic-license',tradeLicenseImageUrl:'test',tinNumber:'test',bankAccountName:'Not A Personal Identity',bankAccountNumber:'synthetic-bank',bankName:'test',branch:'test',verificationStatus:'approved',verifiedAt:new Date()}})
 for(const type of ['trade_license','tin_certificate','bank_statement','nid_front'])await db.sellerVerificationDocuments.create({data:{supplierId:'sp',documentType:type,fileName:'synthetic',status:'verified',reviewedAt:new Date()}})
 const me=ok(await req('s',{path:'/api/profile/me'}));assert.equal(me.fullName,null);assert.equal(me.supplierProfile.contactPersonName,null);assert.equal(me.supplierProfile.companyName,'আদি কারখানা');assert(!JSON.stringify(me).includes('Not A Personal Identity'))
 assert.equal((await req(null)).s,401);assert.equal((await req('a')).s,403);assert.equal((await req('legacy')).s,409);assert.equal(await db.buyerProfiles.count(),2)
 const before=ok(await req('b'));assert.deepEqual(before.editableFields,['fullName','businessName','businessType']);assert.equal(before.values.businessName,'আদি প্রতিষ্ঠান');assert.equal(ok(await req('s')).companyChangeRequiresReview,true)
 const k=randomUUID(),star=cmd('b',one('fullName','আদি নাম','নতুন নাম'));assert.equal((await req('b',{key:k})).s,404);assert.equal(await db.profileIdentityFilings.count(),0)
 for(const [body,status] of [[cmd('other',one('fullName','আদি নাম','ভুল')),409],[cmd('b',one('email','b@example.invalid','x@example.invalid')),422],[cmd('b',one('companyName',null,'Shop')),403],[cmd('b',one('fullName','আদি নাম','আদি নাম')),422],[cmd('b',one('businessType','retailer',' unreviewed ')),422],[cmd('b',{}),422]])assert.equal((await req('b',{key:k,body})).s,status)
 assert.equal((await req('b',{body:star})).s,428);assert.equal(await db.profileIdentityFilings.count(),0)
 const races=await Promise.all([0,1].map(server=>req('b',{key:k,body:star,server})));assert.deepEqual(races.map(x=>x.s).sort(),[200,201]);const first=races[0].j.data;assert.deepEqual(first,races[1].j.data);assert.deepEqual(first.changes,star.changes);assert.equal(first.verificationBefore,null)
 const crossed=await Promise.all([req('b',{key:randomUUID(),body:cmd('b',one('businessType','retailer','wholesaler'))}),req('b',{server:1,key:randomUUID(),body:cmd('b',one('businessName','আদি প্রতিষ্ঠান','নতুন প্রতিষ্ঠান'))})]);assert.deepEqual(crossed.map(x=>x.s),[201,201])
 assert.deepEqual(ok(await req('b')).values,{fullName:'নতুন নাম',businessName:'নতুন প্রতিষ্ঠান',businessType:'wholesaler'})
 const stale=await req('b',{key:randomUUID(),body:cmd('b',{...one('fullName','আদি নাম','ভুল'),...one('businessType','wholesaler','manufacturer')})});assert.equal(stale.s,409);assert.deepEqual(stale.j.fields,['fullName']);assert.equal(ok(await req('b')).values.businessType,'wholesaler')
 const clear=ok(await req('b',{key:randomUUID(),body:cmd('b',one('businessName','নতুন প্রতিষ্ঠান',null))}),201);assert.equal(clear.changes.businessName.value,null)
 const alternatives=await Promise.all(['ক','খ'].map((s,server)=>req('b',{key:randomUUID(),server,body:cmd('b',one('fullName','নতুন নাম',s))})));assert.deepEqual(alternatives.map(x=>x.s).sort(),[201,409]);assert.deepEqual(ok(await req('b',{key:k})),first);assert.deepEqual(ok(await req('b',{key:k,body:star})),first)
 assert.equal((await req('b',{key:k,body:cmd('b',one('fullName','আদি নাম','পৃথক'))})).s,409);assert.equal((await req('other',{key:k})).s,404);assert.equal((await db.buyerProfiles.findUnique({where:{userId:'b'}})).profileCompletionPct,67)
 const ks=randomUUID(),sell=cmd('s',one('companyName','আদি কারখানা','নতুন কারখানা'),true);assert.equal((await req('s',{key:ks,body:{...sell,acceptSupplierVerificationReview:false}})).s,428)
 assert.equal((await db.supplierProfiles.findUnique({where:{id:'sp'}})).verificationStatus,'approved')
 const sold=ok(await req('s',{key:ks,body:sell}),201);assert.equal(sold.verificationBefore,'approved');assert.equal(sold.verificationAfter,'under_review')
 const sp=await db.supplierProfiles.findUnique({where:{id:'sp'}});assert.equal(sp.companyName,'নতুন কারখানা');assert.equal(sp.tradeLicenseNumber,'synthetic-license');assert.equal(sp.bankAccountNumber,'synthetic-bank');assert.equal(sp.bankAccountName,'Not A Personal Identity');assert.equal(sp.verifiedAt,null)
 assert.equal(await db.sellerVerificationDocuments.count({where:{status:'pending'}}),3);assert.equal(await db.sellerVerificationDocuments.count({where:{documentType:'nid_front',status:'verified'}}),1);assert.equal(await db.auditLogs.count({where:{action:'supplier_identity_updated'}}),1);assert.deepEqual(ok(await req('s',{key:ks})),sold)
 assert.equal(await db.profileIdentityFilings.count(),6);assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0);assert.equal(await db.profileAvatarFilings.count(),0)
 assert.equal((await db.users.findUnique({where:{id:'b'}})).isEmailVerified,true)
 console.log('PASS 089/099 two-server owned field-only changes, concurrent distinct fields both survive, stale multi-field rollback and changed-original conflicts, explicit nullable business name, actual supplier approval/document re-review once, no bank-as-person/contact or financial mutations; original after later change without resubmission.')
}finally{await db.$disconnect()}
