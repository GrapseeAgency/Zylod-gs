// Local disposable operator/readiness HTTP regression. No external probes.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { PrismaClient } from '@prisma/client'
const configured=process.env.DATABASE_URL??'', base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/')) throw Error('Disposable absolute SQLite DB required')
const file=realpathSync(configured.slice(5)), root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||
 !isAbsolute(media)||!resolve(media).startsWith(dirname(file)+'/')||base.protocol!=='http:'||
 !['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Use a local disposable DB and loopback server')
const db=new PrismaClient()
async function call(path,expect=200,token,method='GET',body,headers={}){
 const r=await fetch(base.origin+path,{method,headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)})
 const j=await r.json().catch(()=>null);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(j))
 return {j,headers:r.headers}
}
try {
 const l=await call('/api/health/live')
 assert.equal(l.j.status,'live');assert.equal(l.headers.get('cache-control'),'no-store')
 const ready=await call('/api/health/ready')
 assert.equal(ready.j.status,'ready');assert.equal(ready.j.database.status,'reachable');assert.equal(ready.j.database.schema,'compatible')
 assert.equal(ready.j.database.fileAccess,'reported');assert.equal(ready.j.privateKycStorage,'accessible')
 assert.equal(ready.j.liveMarketplaceCertified,false);assert.equal(ready.j.durableStorageVerified,false);assert.equal(ready.j.externalServices,'not_monitored')
 assert.match(ready.j.release.bundle.commit,/^[a-f0-9]{40}$/i);assert.equal(l.j.bundle.commit,ready.j.release.bundle.commit)
 if(process.env.ZYLOD_EXPECTED_WEB_COMMIT){assert.equal(ready.j.release.status,'expected_match');assert.equal(ready.j.release.bundle.commit.toLowerCase(),process.env.ZYLOD_EXPECTED_WEB_COMMIT.toLowerCase())}
 const encoded=JSON.stringify(ready.j);assert(!encoded.includes(file)&&!encoded.includes(media));assert.equal(ready.headers.get('cache-control'),'no-store')
 const startUsers=await db.users.count(),startProducts=await db.products.count()
 const health=(await call('/api/support/status')).j.data
 assert.equal(health.technicalReadiness,'ready');assert(health.services.slice(1).every(s=>s.status==='not_monitored'&&s.uptimePercent===null))
 let diag=(await call('/api/app/diagnostics')).j
 assert.equal(diag.technicalReadiness.status,'ready');assert.equal(diag.status,'database_reachable')
 assert.equal(await db.users.count(),startUsers);assert.equal(await db.products.count(),startProducts)
 const tag=randomUUID().slice(0,8), password=randomUUID()+'-Aa1!'
 const reg=async(role,n)=>(await call('/api/auth/register',201,'','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'@example.invalid',password,fullName:'Synthetic ops fixture',businessName:'Local fixture',...(role==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},{'X-Forwarded-For':'192.0.2.'+n})).j
 const admin=await reg('admin',1),buyer=await reg('buyer',2)
 const route='/api/admin/diagnostics'
 await call(route,401,buyer.token,'POST',{serviceName:'Synthetic unauthorized',status:'down',details:'Local disposable fixture'})
 await call(route,400,admin.token,'POST',{serviceName:'Synthetic no basis',status:'healthy'})
 await call(route,400,admin.token,'POST',{serviceName:'Synthetic future',status:'healthy',details:'Future timestamp refused',observedAt:new Date(Date.now()+60_000).toISOString()})
 const unmeasured=(await call(route,201,admin.token,'POST',{serviceName:'Synthetic checkout '+tag,status:'degraded',details:'Synthetic operator observation, no latency measurement'})).j.data
 assert.equal(unmeasured.responseTimeMs,null);assert.equal(unmeasured.recordedById,admin.user.id);assert(unmeasured.recordedAt)
 const zero=(await call(route,201,admin.token,'POST',{serviceName:'Synthetic zero '+tag,status:'healthy',responseTimeMs:0,details:'Synthetic explicit zero measurement fixture'})).j.data
 assert.equal(zero.responseTimeMs,0)
 const aged=(await call(route,201,admin.token,'POST',{serviceName:'Synthetic stale '+tag,status:'healthy',responseTimeMs:42,observedAt:new Date(Date.now()-2*3600000).toISOString(),details:'Synthetic older observation'})).j.data
 await db.appDiagnostics.create({data:{serviceName:'Synthetic legacy '+tag,status:'healthy'}})
 diag=(await call('/api/app/diagnostics')).j
 const find=name=>diag.services.find(s=>s.serviceName==='Synthetic '+name+' '+tag)
 assert.equal(find('checkout').responseTimeMs,null);assert.equal(find('checkout').freshness,'recent')
 assert.equal(find('zero').responseTimeMs,0);assert.equal(find('stale').freshness,'stale');assert.equal(find('legacy').freshness,'legacy_unattributed');assert.equal(find('legacy').responseTimeMs,null)
 assert(diag.services.every(s=>s.source==='operator_observation'&&!('recordedById'in s)&&!('details'in s)))
 for(const id of [unmeasured.id,zero.id,aged.id])assert.equal(await db.auditLogs.count({where:{entityId:id,actorId:admin.user.id,action:'diagnostic_logged'}}),1)
 console.log('PASS readiness schema/access/identity and immutable attributable operator observations, explicit zero versus unmeasured and stale/legacy')
 const m='/api/admin/maintenance'
 const now=Date.now()
 const window=async(label,start,end,enabled,allowedIps)=>(await call(m,201,admin.token,'POST',{title:'Synthetic '+label+' '+tag,messageEn:'Local fixture announcement',scheduledStart:new Date(now+start).toISOString(),scheduledEnd:new Date(now+end).toISOString(),isActive:enabled,affectedServices:'checkout',...(allowedIps?{allowedIps}:{})})).j.data
 const expired=await window('expired',-7200000,-3600000,true)
 const future=await window('future',3600000,7200000,true)
 await window('disabled',60000,120000,false)
 let announcement=(await call('/api/app/maintenance')).j.data
 assert.equal(announcement.isMaintenanceActive,false);assert.equal(announcement.upcomingSchedule.title,future.title)
 const activeA=await window('active A',-60000,600000,true,'127.0.0.1')
 const activeB=await window('active B',-30000,600000,true)
 announcement=(await call('/api/app/maintenance',200,'','GET',undefined,{'X-Forwarded-For':'127.0.0.1'})).j.data
 assert.equal(announcement.isMaintenanceActive,true);assert.equal(announcement.trafficControlEnforced,false)
 assert.deepEqual(new Set(announcement.activeSchedules.map(s=>s.title)),new Set([activeA.title,activeB.title]))
 assert(!announcement.activeSchedules.some(s=>s.title===expired.title));assert.equal(announcement.upcomingSchedule.title,future.title)
 await call(m+'/'+activeA.id,400,admin.token,'PATCH',{scheduledEnd:new Date(now-120000).toISOString()})
 await call(m+'/'+activeA.id,200,admin.token,'PATCH',{isActive:false})
 await call(m+'/'+activeB.id,200,admin.token,'DELETE')
 announcement=(await call('/api/app/maintenance')).j.data
 assert.equal(announcement.isMaintenanceActive,false);assert.equal(announcement.upcomingSchedule.title,future.title)
 assert.equal(await db.auditLogs.count({where:{entityId:activeA.id,actorId:admin.user.id,action:'maintenance_updated'}}),1)
 assert.equal(await db.auditLogs.count({where:{entityId:activeB.id,actorId:admin.user.id,action:'maintenance_deleted'}}),1)
 console.log('PASS current/future/expired/disabled and overlapping announcement windows, no spoofed IP bypass or invented traffic control')
}finally{await db.$disconnect()}
