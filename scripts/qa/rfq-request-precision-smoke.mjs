// New request quantity must survive submission without being rounded to a different purchase amount.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(){let token='';return async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),other=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
try{
 await register('buyer',buyer,'measurement')
 const create=(extra)=>buyer('/api/rfq',{title:'Measured sourcing '+randomUUID(),description:'Ordinary measured procurement fixture',unit:'kg',...extra})
 const baseline=await db.rfqRequests.count()
 const wrong=await create({quantity:1.235})
 check('an unrepresentable measured request is rejected without creating a different amount',wrong.s===400&&await db.rfqRequests.count()===baseline)
 const hidden=await create({items:[{productName:'Cut cloth',quantity:'0.115',unit:'kg'}]})
 check('the same exact rule applies to constituent legacy request lines, even without a top-level quantity',hidden.s===400&&await db.rfqItems.count()===0)
 const string=await create({quantity:' 1.2500 ',items:[{productName:'Cut cloth',quantity:'1.250',unit:'kg'}]})
 check('legacy decimal strings with insignificant trailing zeroes keep their original numeric value and purchase unit',string.s===201&&string.d.quantity===1.25&&string.d.items[0].quantity===1.25&&string.d.unit==='kg')
 const scientific=await create({quantity:'2.5e-1'}),half=await create({items:[{productName:'Measured fabric',quantity:'.50',unit:'kg'}]})
 check('valid exact decimal exponent and leading-dot representations are preserved without inventing a default quantity',scientific.s===201&&scientific.d.quantity===0.25&&half.s===201&&half.d.quantity===0.5&&half.d.items[0].quantity===0.5)
 const small=await create({quantity:'1.0000000000000000001'})
 check('nonzero textual precision beyond the quantity grid cannot disappear through JavaScript number conversion',small.s===400)
 const beforeDate=await db.rfqRequests.count(),badDate=await create({deadline:'not a calendar date',quantity:2})
 const day=new Date(Date.now()+86400000*7).toISOString().slice(0,10),valid=await create({deadline:day,quantity:2})
 check('malformed date returns a client correction, while a valid legacy date-only deadline keeps its existing interpretation',badDate.s===400&&valid.s===201&&valid.d.deadline===day+'T00:00:00.000Z'&&await db.rfqRequests.count()===beforeDate+1)
 const inquiry=await create({})
 check('description-only request is still an inquiry with no invented quantity or line',inquiry.s===201&&inquiry.d.quantity===null&&inquiry.d.items.length===0)
 const local=await create({quantity:'১,২০৫.২৫'})
 check('well-formed Bengali grouped measurement preserves its actual amount and declared unit',local.s===201&&local.d.quantity===1205.25&&local.d.unit==='kg')
 // Disposable legacy fixture: new-input checks do not rewrite or hide the old stored measurement.
 await db.rfqRequests.update({where:{id:scientific.d.id},data:{quantity:1.235}})
 const old=(await buyer('/api/rfq/'+scientific.d.id)).d
 check('older stored quantities are left visible as recorded; no orders or payment records are created',old.quantity===1.235&&await db.orders.count()===0&&await db.payments.count()===0)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ REQUEST PRECISION REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
