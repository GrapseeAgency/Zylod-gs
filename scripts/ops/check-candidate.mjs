#!/usr/bin/env node
// Finite, read-only technical candidate check. No scheduled monitoring,
// credentials, external provider operations or deployment actions.
import {pathToFileURL} from 'node:url'
const SHA=/^[a-f0-9]{40}$/i
function parseOrigin(input) {
  const url=new URL(input)
  if(url.username||url.password||url.pathname!=='/'||url.search||url.hash||
    !(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) {
    throw Error('Use an exact HTTPS origin or loopback HTTP origin with no credentials/path/query')
  }
  return url.origin
}
async function boundedJson(origin,path,timeoutMs) {
  const response=await fetch(origin+path,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs),headers:{Accept:'application/json'}})
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Unexpected response type')
  const reader=response.body?.getReader()
  if(!reader)throw Error('Empty response')
  let chunks=[],bytes=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      if(bytes>65536){await reader.cancel();throw Error('Oversized response')}
      chunks.push(Buffer.from(value))
    }
  }finally{reader.releaseLock()}
  const json=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  return {status:response.status,json}
}
export async function inspectCandidate(input,expectedCommit,{timeoutMs=6000}={}){
  const origin=parseOrigin(input)
  if(!SHA.test(expectedCommit??'')||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000)throw Error('Provide a full expected commit SHA and a timeout between 100 and 30000 ms')
  const expected=expectedCommit.toLowerCase(),checkedAt=new Date().toISOString()
  const failure=(reason,extra={})=>({ok:false,origin,expectedCommit:expected,checkedAt,reason,...extra,scope:'technical_candidate_only',liveMarketplaceCertified:false})
  let live,ready
  try{
    [live,ready]=await Promise.all([boundedJson(origin,'/api/health/live',timeoutMs),boundedJson(origin,'/api/health/ready',timeoutMs)])
  }catch{return failure('PROBE_UNAVAILABLE_OR_INVALID')}
  const liveCommit=live.json?.bundle?.commit, readyCommit=ready.json?.release?.bundle?.commit
  const validIdentity=typeof liveCommit==='string'&&typeof readyCommit==='string'&&SHA.test(liveCommit)&&SHA.test(readyCommit)&&liveCommit.toLowerCase()===expected&&readyCommit.toLowerCase()===expected
  // Never echo arbitrary remote strings, raw error bodies or configuration.
  const observations={livenessHttpStatus:live.status,readinessHttpStatus:ready.status,commitMatches:validIdentity}
  if(!validIdentity)return failure('IDENTITY_MISMATCH',observations)
  if(live.status!==200||live.json?.status!=='live')return failure('NOT_LIVE',observations)
  const schema=ready.json?.database?.schema
  if(ready.status!==200||ready.json?.status!=='ready'||ready.json?.database?.status!=='reachable'||schema!=='compatible'||
    ready.json?.database?.fileAccess!=='reported'||ready.json?.privateKycStorage!=='accessible'||
    live.json?.bundle?.sourceTreeState!=='clean'||ready.json?.release?.bundle?.sourceTreeState!=='clean') {
    return failure('NOT_READY',observations)
  }
  return {ok:true,origin,expectedCommit:expected,checkedAt,...observations,scope:'technical_candidate_only',externalServicesMonitored:false,liveMarketplaceCertified:false}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [origin,expected,rawTimeout]=process.argv.slice(2)
    const result=await inspectCandidate(origin,expected,rawTimeout===undefined?{}:{timeoutMs:Number(rawTimeout)})
    console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1
  }catch{console.error('Usage: node scripts/ops/check-candidate.mjs <explicit-origin> <full-expected-sha> [timeout-ms]');process.exitCode=2}
}
