// Run with Node 24: node --experimental-transform-types scripts/qa/auth-transport-smoke.mjs
// No provider is called; an in-process relay listens only on loopback.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {deliverAuthCredential, localFixtureDelivery} from '../../src/lib/auth-delivery.ts'
const captures=[]
let accept=true
const server=createServer(async (req,res)=>{
 let body=''
 for await(const part of req) body+=part
 assert.equal(req.headers.authorization,'Bearer local-test')
 captures.push(JSON.parse(body))
 res.writeHead(200,{'Content-Type':'application/json'})
 res.end(JSON.stringify({accepted:accept}))
})
server.listen(0,'127.0.0.1'); await once(server,'listening')
try{
 process.env.NODE_ENV='development'
 process.env.ZYLOD_AUTH_FIXTURE_MODE='0'
 process.env.AUTH_EMAIL_URL='http://127.0.0.1:'+server.address().port
 process.env.AUTH_EMAIL_TOKEN='local-test'
 const credential={recipient:'person@example.invalid',purpose:'register',credential:'123456',expiresAt:new Date(Date.now()+300000)}
 assert.equal(await deliverAuthCredential(credential,'http://127.0.0.1:3147'),'accepted')
 assert.equal(captures[0].purpose,'register'); assert.equal(captures[0].credential,'123456')
 accept=false
 await assert.rejects(deliverAuthCredential(credential,'http://127.0.0.1:3147'),{code:'DELIVERY_FAILED'})
 process.env.NODE_ENV='production';process.env.ZYLOD_AUTH_FIXTURE_MODE='1'
 assert.equal(localFixtureDelivery('http://127.0.0.1:3147'),false)
 await assert.rejects(deliverAuthCredential(credential,'http://127.0.0.1:3147'),{code:'DELIVERY_UNCONFIGURED'})
 console.log('PASS authenticated relay acceptance, refusal and production fixture exclusion')
} finally {server.close();await once(server,'close')}
