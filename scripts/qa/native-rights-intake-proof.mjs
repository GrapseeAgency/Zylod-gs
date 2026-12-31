import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
const f=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-rights-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Only fresh local rights request fixture')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),bcrypt=(await import('bcryptjs')).default
try{
 assert.equal(await db.users.count(),0);const password=randomUUID()+'Aa71';await db.users.create({data:{id:'b',userType:'buyer',email:'owner@example.invalid',authProvider:'email',passwordHash:await bcrypt.hash(password,10)}});await db.users.create({data:{id:'other',userType:'buyer',authProvider:'email'}})
 const weak=await createSession('b'),other=await createSession('other');const signed=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'owner@example.invalid',password})});assert.equal(signed.status,200);const buyer=(await signed.json()).token
 const j=(phase)=>{const out=spawnSync('java',['-cp',process.env.NATIVE_RIGHTS_CP,'com.zylod.wholesale.ui.account.NativeRightsIntakeProofKt',phase],{input:[weak,buyer,other].join('\n')+'\n',encoding:'utf8',timeout:90000});if(out.status!==0)throw Error(out.stderr.slice(0,1000));console.log(out.stdout.trim())}
 const then=new Date('2026-12-30T10:00:00Z');await db.contactSubmissions.createMany({data:Array.from({length:23},(_,i)=>({id:'historic'+i,userId:'b',name:'Historical owner',email:'legacy@example.invalid',category:'data_rights',subject:'Data Rights Request: ACCESS',message:'synthetic historical case',createdAt:then}))})
 j('file');const r=await db.privacyRequestFilings.findFirstOrThrow({where:{requestType:'deletion'}});await db.supportTickets.update({where:{id:r.ticketId},data:{status:'closed'}})
 j('read');assert.equal(await db.supportTickets.count(),2);assert.equal(await db.privacyRequestFilings.count(),2);assert.equal(await db.users.count({where:{id:'b',accountStatus:'active'}}),1);assert.equal(await db.orders.count(),0)
}finally{await db.$disconnect()}
