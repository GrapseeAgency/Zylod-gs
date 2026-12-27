import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {inspectCandidate} from '../ops/check-candidate.mjs'
const sha='a'.repeat(40),other='b'.repeat(40)
let mode='good',redirectHits=0
const server=createServer((req,res)=>{
 const route=req.url
 if(route==='/unexpected'){redirectHits++;res.writeHead(200);res.end();return}
 if(mode==='redirect'&&route==='/api/health/ready'){res.writeHead(302,{Location:'/unexpected'});res.end();return}
 if(mode==='timeout'&&route==='/api/health/ready')return
 res.setHeader('Content-Type','application/json')
 if(mode==='invalid'&&route==='/api/health/ready'){res.end('not json');return}
 const bundle={commit:route==='/api/health/ready'&&mode==='wrong'?other:sha,sourceTreeState:'clean'}
 if(route==='/api/health/live'){res.end(JSON.stringify({status:'live',bundle}));return}
 if(route==='/api/health/ready'){
  if(mode==='notready')res.statusCode=503
  res.end(JSON.stringify({status:mode==='notready'?'not_ready':'ready',release:{bundle},database:{status:'reachable',schema:'compatible',fileAccess:'reported'},privateKycStorage:'accessible'}));return
 }
 res.writeHead(404);res.end('{}')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const base='http://127.0.0.1:'+server.address().port
try{
 const result=await inspectCandidate(base,sha);assert(result.ok&&result.commitMatches&&!result.liveMarketplaceCertified)
 for(const [m,reason] of [['wrong','IDENTITY_MISMATCH'],['notready','NOT_READY'],['redirect','PROBE_UNAVAILABLE_OR_INVALID'],['invalid','PROBE_UNAVAILABLE_OR_INVALID'],['timeout','PROBE_UNAVAILABLE_OR_INVALID']]){
  mode=m;const result=await inspectCandidate(base,sha,{timeoutMs:250});assert.equal(result.ok,false);assert.equal(result.reason,reason)
 }
 assert.equal(redirectHits,0)
 await assert.rejects(inspectCandidate('http://example.invalid',sha))
 await assert.rejects(inspectCandidate(base+'/some/path',sha))
 await assert.rejects(inspectCandidate(base,'unknown'))
 console.log('PASS finite candidate identity/readiness probe, reject mismatch, not-ready, redirect, malformed response, timeout and invalid origin')
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
