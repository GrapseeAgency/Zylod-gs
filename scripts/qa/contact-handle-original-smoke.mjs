import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const raw=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!raw||!/^\/tmp\/zylod-contact-handles-reviewed-[\w-]+\.sqlite$/.test(raw)||realpathSync(raw)!==raw||new Set(hosts).size!==2||!hosts.every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Two distinct loopback processes and a disposable synthetic database are required.')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const p='/api/profile/linked-accounts',f=p+'/filings',tokens={},users=['u','other','broken','dup','complete','prior'],date='2019-02-11T13:00:37.000Z'
const req=async(id,route=p,{key,body,method=body?'POST':'GET',host=0}={})=>{const r=await fetch(hosts[host]+route,{method,headers:{...id&&{Authorization:'Bearer '+tokens[id]},...key&&{'Idempotency-Key':key},...body&&{'Content-Type':'application/json'}},...body&&{body:JSON.stringify(body)}});return {s:r.status,j:await r.json()}}
const ok=(r,s=200)=>{assert.equal(r.s,s,JSON.stringify(r.j));return r.j.data}
const cmd=(ownerId,expected,change)=>({ownerId,expected,acknowledgeContactOnly:true,...change})
try{
 assert.equal(await db.users.count(),0)
 for(const id of users){await db.users.create({data:{id,userType:'buyer',authProvider:id==='u'?'google':'email',email:id+'-contact-fixture@example.invalid',...id==='u'&&{googleId:'legacy-import-only'}}});tokens[id]=await createSession(id)}
 const def=ok(await req('u'));assert.equal(def.configured,false);assert.equal(await db.userSettings.count(),0);assert.deepEqual(ok(await req('u','/api/profile/settings')).linkedAccounts,[]);assert(!JSON.stringify(await req('u','/api/profile/settings')).includes('contact-fixture@example.invalid'))
 const old=[{provider:'instagram',handle:'legacy-record-without-filing-date',extra:'original_field'},{id:'only-real',provider:'facebook',handle:'stored-contact',linkedAt:date,extra:['preserve']},{unknown:true}]
 await db.userSettings.create({data:{userId:'u',linkedAccounts:JSON.stringify(old)}});await db.userSettings.create({data:{userId:'other',theme:'dark'}})
 await db.userSettings.create({data:{userId:'broken',linkedAccounts:'{invalid'}})
 await db.userSettings.create({data:{userId:'dup',linkedAccounts:JSON.stringify([{id:'ambiguous',provider:'google',handle:'declaration-1'},{id:'ambiguous',provider:'google',handle:'declaration-2',linkedAt:'not-a-date'}])}})
 await db.userSettings.create({data:{userId:'complete',linkedAccounts:JSON.stringify([null,false,{},'x',{provider:'google',handle:'historic'}])}})
 const hist=await db.userSettings.create({data:{userId:'prior',linkedAccounts:'[]'}});await db.auditLogs.create({data:{actorId:'prior',action:'user_settings_updated',entityType:'userSettings',entityId:hist.id,metadata:JSON.stringify({keys:['linkedAccounts'],linkedAccountAction:'unlinked',provider:'facebook'})}})
 assert.equal(ok(await req('prior')).source,'historical_edit');assert.equal(ok(await req('other')).configured,false)
 const view=ok(await req('u')),again=ok(await req('u',p,{host:1}));assert.deepEqual(again,view);assert.deepEqual(view.accounts.map(v=>[v.id,v.linkedAt,v.removable]),[[null,null,false],['only-real',date,true]])
 assert.equal(view.unreadableEntryCount,1);assert.equal(view.remainingCapacity,2);assert.equal(view.effects.providerSignInLinked,false);assert.equal(view.effects.publicContactPublication,false)
 assert.deepEqual(ok(await req('u','/api/profile/settings')).linkedAccounts,view.accounts);assert.equal((await req('u',p+'/only-real/disconnect',{method:'DELETE'})).s,501);assert.equal((await req('u',p+'/only-real/connect',{method:'POST'})).s,501)
 assert.deepEqual(ok(await req('u')),view);assert(ok(await req('dup')).accounts.every(v=>!v.removable&&v.linkedAt===null));assert.equal((await req('dup',p+'/ambiguous',{method:'DELETE'})).s,409)
 assert.equal(ok(await req('broken')).storageReadable,false);assert.equal((await req('broken',p,{body:{provider:'google',handle:'new'}})).s,409);assert.equal((await db.userSettings.findUnique({where:{userId:'broken'}})).linkedAccounts,'{invalid');assert.equal((await req('complete',p,{body:{provider:'google',handle:'new'}})).s,409)
 const key=randomUUID(),body=cmd('u',view.basis,{action:'add',provider:'whatsapp',handle:'synthetic-private-number'});assert.equal((await req('u',f,{key})).s,404);assert.equal((await req(null,f,{key})).s,401);assert.equal((await req('other',f,{key,body})).s,409);assert.equal(await db.contactHandleFilings.count(),0)
 const sends=await Promise.all([0,1].map(host=>req('u',f,{key,body,host})));assert.deepEqual(sends.map(r=>r.s).sort(),[200,201]);const original=sends[0].j.data;assert.deepEqual(original,sends[1].j.data);assert.equal(original.provider,'whatsapp');assert.equal(original.effects.alternateLoginProven,false);assert(!JSON.stringify(original).includes('synthetic-private-number'))
 const fresh=ok(await req('u'));assert.equal(fresh.basis.revision,1);assert.equal(fresh.remainingCapacity,1);assert.deepEqual(JSON.parse((await db.userSettings.findUnique({where:{userId:'u'}})).linkedAccounts).slice(0,3),old)
 assert.equal((await req('u',f,{key,body:{...body,handle:'different'}})).s,409);assert.equal((await req('u',f,{key:randomUUID(),body:cmd('u',view.basis,{action:'remove',entryId:'only-real'})})).s,409)
 const remove=cmd('u',fresh.basis,{action:'remove',entryId:original.entryId}),rmKey=randomUUID(),removed=ok(await req('u',f,{key:rmKey,body:remove}),201);assert.equal(removed.entryId,original.entryId);assert.equal(removed.action,'remove');assert.deepEqual(ok(await req('u',f,{key})),original);assert.deepEqual(ok(await req('u',f,{key:rmKey})),removed);assert.deepEqual(ok(await req('u',f,{key,body})),original);assert.equal((await req('other',f,{key})).s,404)
 assert.deepEqual(JSON.parse((await db.userSettings.findUnique({where:{userId:'u'}})).linkedAccounts),old);assert.equal((await req('other',p+'/only-real',{method:'DELETE'})).s,404)
 const alt=ok(await req('u',p,{body:{provider:'instagram',handle:'legacy-compatible'}}),201);const row=alt.accounts.find(v=>v.handle==='legacy-compatible');assert(row.removable&&row.linkedAt);assert.equal((await req('u',p+'/'+row.id+'/disconnect',{method:'DELETE'})).s,501);ok(await req('u',p+'/'+row.id,{method:'DELETE'}))
 const u=await db.users.findUnique({where:{id:'u'}});assert.equal(u.googleId,'legacy-import-only');assert.equal(u.authProvider,'google');assert.equal(u.email,'u-contact-fixture@example.invalid');assert.equal(await db.contactHandleFilings.count(),4);assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0);assert.equal(await db.supportTickets.count(),0)
 console.log('PASS 096 two real application processes: no invented provider link, ID or date, original corrupt/ambiguous/unknown history preserved, distinct explicit handle removal vs unsupported disconnection, stale and competing devices, owner-only original after later removal, no published contact/login/provider change.')
}finally{await db.$disconnect()}
