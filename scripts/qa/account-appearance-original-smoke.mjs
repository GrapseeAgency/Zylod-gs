import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5),bases=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-appearance-choice-[\w-]+\.sqlite$/.test(f)||f!==realpathSync(f)||new Set(bases).size!==2||!bases.every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Only two local application processes on a disposable appearance fixture')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),tokens={}
const req=async(id,f,{key,body,host=0}={})=>{const r=await fetch(bases[host]+'/api/profile/'+f,{method:body?'PATCH':'GET',headers:{...id&&{Authorization:'Bearer '+tokens[id]},...key&&{'Idempotency-Key':key},...body&&{'Content-Type':'application/json'}},...body&&{body:JSON.stringify(body)}});return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}}
const ok=(r,n=200)=>{assert.equal(r.s,n,JSON.stringify(r.j));return r.j.data}
const state=({value,source,revision})=>({value,source,revision})
const audit=(actorId,entityId,field,value,at)=>db.auditLogs.create({data:{actorId,entityId,action:'user_settings_updated',entityType:'userSettings',createdAt:new Date(at),metadata:JSON.stringify({keys:[field],[field]:value})}})
const change=(ownerId,read,value)=>({ownerId,expected:state(read),value})
try{assert.equal(await db.users.count(),0);for(const id of ['blank','privacy','imported','historic','tied','other']){await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});tokens[id]=await createSession(id)}
 const defaults=ok(await req('blank','theme'));assert.deepEqual(state(defaults),{value:'system',source:'platform_default',revision:0});assert.equal(defaults.configured,false)
 const lang=ok(await req('blank','language'));assert.equal(lang.language,'bn');assert.equal(lang.configured,false);assert.equal(await db.userSettings.count(),0)
 const key=randomUUID();assert.equal((await req('blank','theme',{key})).s,404);assert.equal((await req(null,'theme')).s,401)
 const profile=await db.userSettings.create({data:{userId:'privacy',profileVisibility:'private'}})
 await audit('privacy',profile.id,'profileVisibility','private','2020-01-01');assert.equal(ok(await req('privacy','language')).configured,false);assert.equal(ok(await req('privacy','theme')).configured,false)
 const imported=await db.userSettings.create({data:{userId:'imported',language:'en'}});await audit('other',imported.id,'language','en','2021-01-01')
 const noEvidence=ok(await req('imported','language'));assert.equal(noEvidence.value,'en');assert.equal(noEvidence.source,'legacy_unattributed');assert.equal(noEvidence.configured,false)
 const historic=await db.userSettings.create({data:{userId:'historic',language:'en',theme:'light'}});await audit('historic',historic.id,'language','bn','2020-01-01');await audit('historic',historic.id,'language','en','2021-01-01');await audit('historic',historic.id,'theme','dark','2022-01-01')
 const h=ok(await req('historic','language'));assert.equal(h.configured,true);assert.equal(h.source,'legacy_explicit');assert.equal(ok(await req('historic','theme')).configured,false)
 const tied=await db.userSettings.create({data:{userId:'tied',theme:'dark'}});for(const v of ['light','dark'])await audit('tied',tied.id,'theme',v,'2021-01-01')
 assert.equal(ok(await req('tied','theme')).configured,false);assert.equal(await db.accountAppearanceFilings.count(),0)
 const body=change('blank',defaults,'dark');assert.equal((await req('other','theme',{key,body})).s,409);assert.equal((await req('blank','theme',{key,body:{...body,value:'auto-tint'}})).s,400);assert.equal((await req('blank','theme',{body:{theme:'dark',language:'en'}})).s,400)
 const dup=await Promise.all([0,1].map(host=>req('blank','theme',{key,body,host})));assert.deepEqual(dup.map(x=>x.s).sort(),[200,201]);assert.deepEqual(dup[0].j.data,dup[1].j.data);const saved=dup[0].j.data;assert.deepEqual(saved.expected,state(defaults));assert.deepEqual(saved.result,{value:'dark',source:'owner_selected',revision:1});assert.equal(saved.devicePreferenceChanged,false)
 assert.equal(ok(await req('blank','language')).source,'platform_default');const langKey=randomUUID();ok(await req('blank','language',{key:langKey,body:change('blank',lang,'bn')}),201);assert.equal(ok(await req('blank','language')).configured,true)
 const old=ok(await req('blank','theme'));const split=await Promise.all(['light','system'].map((v,host)=>req('blank','theme',{key:randomUUID(),body:change('blank',old,v),host})));assert.deepEqual(split.map(x=>x.s).sort(),[201,409])
 const undo=ok(await req('blank','theme',{body:{theme:'dark'}}));assert.equal(undo.revision,3);assert.equal(undo.theme,'dark');assert.equal(undo.configured,true)
 assert.equal((await req('blank','theme',{key:randomUUID(),body:change('blank',old,'system')})).s,409);assert.deepEqual(ok(await req('blank','theme',{key})),saved);assert.deepEqual(ok(await req('blank','theme',{key,body})),saved);assert.equal((await req('blank','theme',{key,body:change('blank',defaults,'light')})).s,409)
 assert.equal((await req('blank','language',{key})).s,404);assert.equal((await req('other','theme',{key})).s,404);assert.equal(await db.accountAppearanceFilings.count(),4)
 assert.equal(await db.auditLogs.count({where:{actorId:'blank',action:'user_settings_updated'}}),4);assert.equal((await db.userSettings.findUnique({where:{userId:'privacy'}})).profileVisibility,'private');assert.equal(await db.orders.count(),0);assert.equal(await db.notifications.count(),0)
 console.log('PASS 094/095 actual independent HTTP processes and synthetic SQLite: no row on reads; unrelated privacy row, unattributed or foreign-audited stored value and conflicting tied evidence do not configure appearance; genuine historic field choice retained; original recalled after legacy-compatible and concurrent edits, ABA rejected; current theme and language independent; zero provider or device actions.')
}finally{await db.$disconnect()}
