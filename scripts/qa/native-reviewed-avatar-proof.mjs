import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-avatar-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE))throw Error('Disposable avatar loopback required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{assert.equal(await db.users.count(),0);const tokens=[]
 for(const id of ['owner','other']){await db.users.create({data:{id,userType:'buyer',email:id+'@example.invalid',authProvider:'email',accountStatus:'active',avatarUrl:id==='owner'?'/legacy-synthetic-reference':null}});tokens.push(await createSession(id))}
 const z=spawnSync('java',['-Djava.awt.headless=true','-cp',process.env.NATIVE_AVATAR_CP,'com.zylod.wholesale.ui.account.NativeReviewedAvatarProofKt'],{input:tokens.join('\n')+'\n',encoding:'utf8',timeout:90000});if(z.status!==0)throw Error(z.stderr.slice(0,1100));console.log(z.stdout.trim());assert.equal(await db.profileAvatarFilings.count(),2);const state=await db.profileAvatarState.findUnique({where:{userId:'owner'}});assert.equal(state.revision,2);assert.equal(state.jpeg,null);assert.equal(await db.orders.count(),0)
}finally{await db.$disconnect()}
