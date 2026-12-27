/** Synthetic auth acceptance only. No provider calls and no real user data. */
import assert from 'node:assert/strict'
import {PrismaClient} from '@prisma/client'
import {generateTOTPCode} from '../../src/lib/totp.ts'
const base=process.env.QA_BASE??'http://127.0.0.1:3147'
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname)||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Local disposable DB with explicit bootstrap required')
const db=new PrismaClient()
const email='fixture-auth-'+Date.now()+'@example.invalid',password='FixtureAuth-1234!'
async function post(path,body,token){
 const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
 return {status:r.status,body:await r.json(),cookies:r.headers.getSetCookie?.()??[]}
}
try{
 const start=await db.users.count()
 const unauthorizedAdmin=await post('/api/auth/register',{userType:'admin',authProvider:'email',email:'not-provisioned@example.invalid',password})
 assert.equal(unauthorizedAdmin.status,403)
 for(const provider of ['google','facebook'])assert.equal((await post('/api/auth/'+provider,{})).status,503)
 assert.equal(await db.users.count(),start)
 const reg=await post('/api/auth/register',{userType:'buyer',authProvider:'email',email,password})
 assert.equal(reg.status,201);const userId=reg.body.user.id
 const setup=await post('/api/auth/2fa/setup',{userId,method:'authenticator'},reg.body.token)
 assert.equal(setup.status,200)
 const verifyBody={userId,method:'authenticator',code:generateTOTPCode(setup.body.secret)}
 assert.equal((await post('/api/auth/2fa/verify',verifyBody)).status,401)
 const enrollment=await post('/api/auth/2fa/verify',verifyBody,reg.body.token)
 assert.equal(enrollment.status,200);assert(!enrollment.body.token)
 const login=await post('/api/auth/login',{email,password})
 assert.equal(login.status,200);assert(login.body.requires2FA);assert(!login.body.token)
 const complete={...verifyBody,code:generateTOTPCode(setup.body.secret),challengeToken:login.body.challengeToken}
 const verified=await post('/api/auth/2fa/verify',complete)
 assert.equal(verified.status,200);assert(verified.body.token)
 assert.equal((await post('/api/auth/2fa/verify',complete)).status,401)
 const browserLogin=await post('/api/auth/login',{email,password})
 const cookie=browserLogin.cookies.find(c=>c.startsWith('zylod-2fa-challenge='))?.split(';')[0]
 assert(cookie,'browser receives the HttpOnly sign-in challenge')
 const browserVerify=await fetch(base+'/api/auth/2fa/verify',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({...verifyBody,code:generateTOTPCode(setup.body.secret)})})
 assert.equal(browserVerify.status,200)
 assert((await browserVerify.json()).token)
 assert.equal((await post('/api/auth/2fa/setup',{userId,method:'authenticator'},verified.body.token)).status,409)
 console.log('PASS configured admin gate, provider-unavailable behavior, authenticated enrollment and one-time login challenge')
}finally{await db.$disconnect()}
