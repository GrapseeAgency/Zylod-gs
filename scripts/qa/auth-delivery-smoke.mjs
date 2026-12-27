import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
const base = process.env.QA_BASE ?? 'http://127.0.0.1:3147'
if (!['127.0.0.1','localhost'].includes(new URL(base).hostname) || process.env.ZYLOD_QA_DISPOSABLE_DB !== '1') throw Error('Local disposable DB required')
const db = new PrismaClient()
const email = 'buyer-'+Date.now()+'@example.invalid'
let token = ''
async function request(path,body,method='POST'){
 const response = await fetch(base+path,{ method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
 return {status:response.status, body:await response.json()}
}
try {
 const original = await db.otpCodes.count()
 const sent = await request('/api/auth/otp/send',{phoneOrEmail:email,purpose:'register'})
 if (process.env.ZYLOD_AUTH_FIXTURE_MODE !== '1') {
   assert.equal(sent.status,503); assert.equal(sent.body.code,'DELIVERY_UNCONFIGURED')
   assert.equal(await db.otpCodes.count(),original)
   assert(!sent.body.devCode)
 } else {
   assert.equal(sent.status,200); assert.match(sent.body.devCode,/^\d{6}$/)
   assert.equal((await request('/api/auth/otp/verify',{phoneOrEmail:email,purpose:'login',code:sent.body.devCode})).status,403)
   const verify = await request('/api/auth/otp/verify',{phoneOrEmail:email,purpose:'register',code:sent.body.devCode})
   assert.equal(verify.status,200); assert.match(verify.body.registrationProof,/^[a-f0-9]{64}$/); assert.notEqual(verify.body.token,verify.body.registrationProof)
   const reg=await request('/api/auth/register',{email,userType:'buyer',authProvider:'phone_otp',password:'Fixture-Strong-123!',registrationProof:verify.body.registrationProof})
   assert.equal(reg.status,201); assert.equal(reg.body.user.isEmailVerified,true); assert.equal(reg.body.user.isPhoneVerified,false)
   token=reg.body.token
   const challenge=await request('/api/auth/otp/send',{phoneOrEmail:email,purpose:'verify_email'})
   assert.equal(challenge.status,200)
   const verified=await request('/api/auth/otp/verify',{phoneOrEmail:email,purpose:'verify_email',code:challenge.body.devCode})
   assert.equal(verified.status,200); assert(!verified.body.token)
   assert.equal((await request('/api/auth/otp/verify',{phoneOrEmail:email,purpose:'verify_email',code:challenge.body.devCode})).status,401)
   const reset=await request('/api/auth/forgot-password',{email})
   assert.equal(reset.status,200); assert.match(reset.body.devToken,/^[a-f0-9]{64}$/)
   assert.equal((await request('/api/auth/reset-password',{token:reset.body.devToken,password:'Fixture-Updated-123!',confirmPassword:'Fixture-Updated-123!'})).status,200)
   assert.equal((await request('/api/auth/reset-password',{token:reset.body.devToken,password:'Fixture-Updated-123!',confirmPassword:'Fixture-Updated-123!'})).status,400)
 }
 console.log('PASS auth delivery and verification invariants')
} finally { await db.$disconnect() }
