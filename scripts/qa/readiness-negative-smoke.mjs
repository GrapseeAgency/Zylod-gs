// Read-only negative readiness check against an intentionally bad disposable candidate.
import assert from 'node:assert/strict'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable local server required')
const reason=process.argv[2]
assert(['schema','identity','storage','catalog_storage'].includes(reason))
const l=await fetch(base.origin+'/api/health/live');assert.equal(l.status,200)
const readiness=await fetch(base.origin+'/api/health/ready');assert.equal(readiness.status,503)
const j=await readiness.json();assert.equal(j.status,'not_ready');assert.equal(j.liveMarketplaceCertified,false)
if(reason==='schema'){assert.equal(j.database.status,'reachable');assert.equal(j.database.schema,'mismatch')}
if(reason==='identity')assert.equal(j.release.status,'expected_mismatch')
if(reason==='catalog_storage'){
 assert.equal(j.publicCatalogStorage,'configured_unavailable')
 assert.equal(j.database.schema,'compatible');assert.equal(j.privateKycStorage,'accessible')
 assert.equal(j.durableStorageVerified,false)
 const {existsSync}=await import('node:fs');assert(!existsSync(process.env.PRODUCT_MEDIA_UPLOAD_DIR))
}
if(reason==='storage')assert.equal(j.privateKycStorage,'unsafe_or_unavailable')
const status=await fetch(base.origin+'/api/support/status');assert.equal(status.status,200)
const body=await status.json();assert.equal(body.data.technicalReadiness,'not_ready')
if(reason==='schema')assert.equal(body.data.services[0].status,'degraded')
console.log('PASS liveness remains available but technical readiness is 503 for deliberate '+reason+' failure')
