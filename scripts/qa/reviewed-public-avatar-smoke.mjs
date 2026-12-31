import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {realpathSync} from 'node:fs'
import sharp from 'sharp'
const file=process.env.DATABASE_URL?.slice(5),origins=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-avatar-reviewed-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(origins).size!==2||!origins.every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Only two local production servers and a disposable synthetic fixture')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const api='/api/profile/photo',tokens={}
const req=async(path,who,opt={})=>{const {method='GET',key,body,host=0,raw=false}=opt,r=await fetch(origins[host]+path,{method,headers:{...who&&{Authorization:'Bearer '+tokens[who]},...key&&{'Idempotency-Key':key},...body&&!(body instanceof FormData)&&{'Content-Type':'application/json'}},...body&&{body:body instanceof FormData?body:JSON.stringify(body)}});return {s:r.status,j:raw?null:await r.json(),cache:r.headers.get('cache-control'),r}}
const basis=(revision,avatarUrl)=>({expectedRevision:revision,expectedAvatarUrl:avatarUrl})
const upload=(b,buf,k,i=0,mime='image/jpeg',name='private-synthetic-original.jpg')=>{const f=new FormData();f.set('photo',new Blob([buf],{type:mime}),name);f.set('expectedRevision',String(b.expectedRevision));f.set('expectedAvatarUrl',b.expectedAvatarUrl??'');f.set('publishAsPublicAvatar','true');return {method:'POST',body:f,key:k,host:i}}
const del=(b,k,host=0)=>({method:'DELETE',body:{...b,removeReviewedPhoto:true},key:k,host})
const ok=(r,n=200)=>{assert.equal(r.s,n,JSON.stringify(r.j));return r.j.data}
const sha=b=>createHash('sha256').update(b).digest('hex')
try{
 assert.equal(await db.users.count(),0);for(const who of ['buyer','other','legacy']){await db.users.create({data:{id:who,userType:'buyer',authProvider:'email',...who==='legacy'&&{avatarUrl:'/uploads/avatars/legacy-source.jpg'}}});tokens[who]=await createSession(who)}
 const rgb=await sharp({create:{width:42,height:19,channels:3,background:'#183967'}}).jpeg().withMetadata({orientation:6}).toBuffer(),blue=await sharp({create:{width:19,height:38,channels:3,background:'#1155bb'}}).png().toBuffer()
 const zero=basis(0,null),k=randomUUID(),later=randomUUID(),other=randomUUID(),dKey=randomUUID()
 const start=ok(await req(api,'buyer'));assert.equal(start.revision,0);assert.equal(start.avatarUrl,null);assert.equal(start.source,'none');assert.equal(start.publicPhoto,false)
 assert.equal((await req(api,'buyer',{key:k})).s,404);assert.equal((await req(api,null)).s,401);assert.equal(await db.profileAvatarState.count(),0)
 assert.equal((await req(api,'buyer',upload(zero,rgb,null))).s,428);assert.equal((await req('/api/profile/me','buyer',{method:'PATCH',body:{avatarUrl:null}})).s,428)
 assert.equal((await req(api,'buyer',upload(zero,Buffer.from('not an image'),k))).s,422);assert.equal((await req(api,'buyer',upload(zero,blue,k,0,'image/jpeg'))).s,415)
 const impossible=upload(zero,rgb,k);impossible.body.set('public','yes');assert.equal((await req(api,'buyer',impossible)).s,422)
 assert.equal((await req(api,'buyer',del(zero,dKey))).s,409);assert.equal(await db.profileAvatarFilings.count(),0)
 const attempts=await Promise.all([0,1].map(i=>req(api,'buyer',upload(zero,rgb,k,i))));assert.deepEqual(attempts.map(v=>v.s).sort(),[200,201]);assert.deepEqual(attempts[0].j.data,attempts[1].j.data);const one=attempts[0].j.data,path1=one.result.avatarUrl
 assert.equal(one.operation,'replace');assert.equal(one.submittedSha256,sha(rgb));assert.equal(one.image.width,19);assert.equal(one.image.height,42);assert.deepEqual(one.previous,{revision:0,avatarUrl:null});assert.equal(one.result.revision,1);assert(!JSON.stringify(one).includes('private-synthetic-original'))
 assert.equal((await req(api,'other',{key:k})).s,404);assert.deepEqual(ok(await req(api,'buyer',{key:k})),one);assert.equal((await req(api,'buyer',upload(zero,blue,k,0,'image/png'))).s,409)
 let content=await req(path1,null,{raw:true});assert.equal(content.s,200);assert.equal(content.r.headers.get('content-type'),'image/jpeg');assert(content.cache.includes('no-store'));assert.equal(content.r.headers.get('x-content-type-options'),'nosniff')
 const normalized=await sharp(Buffer.from(await content.r.arrayBuffer())).metadata();assert.equal(normalized.width,19);assert.equal(normalized.height,42);assert(!normalized.exif&&!normalized.orientation)
 assert.equal((await req(path1,null,{raw:true,method:'HEAD'})).s,200);assert.equal(ok(await req('/api/profile/me','buyer')).avatarUrl,path1)
 const base1=basis(1,path1);assert.equal((await req(api,'buyer',del(zero,dKey))).s,409);assert.equal((await req(api,'buyer',upload(basis(1,'wrong'),blue,later,0,'image/png'))).s,409)
 const two=ok(await req(api,'buyer',upload(base1,blue,later,1,'image/png')),201),path2=two.result.avatarUrl;assert.notEqual(path2,path1);assert.equal(two.retiredPrevious,'managed_public_copy_revoked');assert.equal((await req(path1,null,{raw:true})).s,404);assert.equal((await req(path2,null,{raw:true})).s,200)
 assert.deepEqual(ok(await req(api,'buyer',upload(zero,rgb,k))),one);assert.equal(ok(await req(api,'buyer')).avatarUrl,path2)
 const base2=basis(2,path2),race=await Promise.all([0,1].map(i=>req(api,'buyer',del(base2,dKey,i))));assert.deepEqual(race.map(x=>x.s).sort(),[200,201]);const removed=race[0].j.data;assert.deepEqual(race[1].j.data,removed);assert.equal(removed.result.revision,3);assert.equal(removed.result.avatarUrl,null);assert.equal(removed.publicAtFiling,false);assert.equal((await req(path2,null,{raw:true})).s,404);assert.equal((await req(path1,null,{raw:true})).s,404)
 assert.deepEqual(ok(await req(api,'buyer',{key:k})),one);assert.deepEqual(ok(await req(api,'buyer',{key:later})),two);assert.deepEqual(ok(await req(api,'buyer',{key:dKey})),removed);assert.equal((await req(api,'buyer',del(base1,dKey))).s,409)
 const none=ok(await req(api,'buyer'));assert.equal(none.revision,3);assert.equal(none.source,'none');assert.equal(await db.profileAvatarState.count({where:{jpeg:{not:null}}}),0);assert.equal(await db.profileAvatarFilings.count({where:{userId:'buyer'}}),3)
 const l=ok(await req(api,'legacy'));assert.equal(l.source,'legacy_reference');assert.equal(l.revision,0);assert.equal(l.publicPhoto,null);const gone=ok(await req(api,'legacy',del(basis(0,l.avatarUrl),randomUUID())),201);assert.equal(gone.retiredPrevious,'legacy_reference_unlinked')
 const diff=await Promise.all([0,1].map((i)=>req(api,'other',upload(zero,i?rgb:blue,randomUUID(),i,i?'image/jpeg':'image/png'))));assert.deepEqual(diff.map(x=>x.s).sort(),[201,409]);assert.equal(await db.profileAvatarFilings.count({where:{userId:'other'}}),1)
 const present=ok(await req(api,'other'));await db.users.update({where:{id:'other'},data:{accountStatus:'suspended'}});assert.equal((await req(present.avatarUrl,null,{raw:true})).s,404)
 assert.equal(await db.auditLogs.count({where:{action:{in:['profile_avatar_published','profile_avatar_removed']}}}),5)
 assert.equal(await db.payments.count(),0);assert.equal(await db.driverShipmentPhotos.count(),0)
 console.log('PASS 090: two-server exact owner upload/replay, original recovery without image, different-intent/stale-device conflicts, previous public JPEG revoked after replacement/remove/suspension, actual EXIF rotation/stripping, no historical managed bytes or fabricated legacy deletion.')
}finally{await db.$disconnect()}
