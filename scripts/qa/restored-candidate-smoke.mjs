// Read-only verification of a restored candidate actually served by the
// production Next application. Manifest/DB/media are disposable CI fixtures.
import assert from 'node:assert/strict'
import {realpathSync,readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {recordSqlite,recordMedia} from './sqlite-restore-record.mjs'
import {inspectCandidate} from '../ops/check-candidate.mjs'
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const manifestFile=process.argv[2]?realpathSync(process.argv[2]):''
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!manifestFile.startsWith(root+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable restoration and loopback required')
const manifest=JSON.parse(readFileSync(manifestFile,'utf8'))
const restored=realpathSync(manifest.restoredDatabase),media=realpathSync(manifest.restoredMediaDir)
if(!restored.startsWith(root+'/')||!media.startsWith(root+'/')||process.env.DATABASE_URL!=='file:'+restored||realpathSync(process.env.KYC_PRIVATE_DIR??'')!==media)throw Error('Server must boot the exact independent restored DB/media pair')
const db=new DatabaseSync(restored,{readOnly:true})
async function call(path){const r=await fetch(base.origin+path);assert.equal(r.status,200,path);return r.json()}
try{
 assert.deepEqual(recordSqlite(db),manifest.record,'Fresh boot changed database fixture')
 assert.deepEqual(await recordMedia(media),manifest.mediaManifest,'Fresh boot changed private media fixture')
 const check=await call('/api/health/ready');assert.equal(check.status,'ready');assert.equal(check.database.schema,'compatible');assert.equal(check.privateKycStorage,'accessible')
 if(process.env.ZYLOD_EXPECTED_WEB_COMMIT)assert.equal(check.release.status,'expected_match')
 const live=await call('/api/health/live');assert.equal(live.bundle.commit,check.release.bundle.commit)
 const observed=await inspectCandidate(base.origin,process.env.ZYLOD_EXPECTED_WEB_COMMIT??live.bundle.commit)
 assert(observed.ok,JSON.stringify(observed))
 const p=db.prepare('SELECT p.id,p.stockQuantity FROM products p JOIN supplierProfiles s ON p.supplierId=s.id JOIN users u ON u.id=s.userId WHERE p.isActive=1 AND p.isApproved=1 AND s.verificationStatus=\'approved\' AND u.accountStatus=\'active\' ORDER BY p.id LIMIT 1').get()
 assert(p,'Restored fixture should contain an actual approved synthetic product')
 const detail=await call('/api/products/'+encodeURIComponent(p.id));assert.equal(detail.success,true);assert.equal(detail.data.id,p.id);assert.equal(detail.data.stockQuantity,p.stockQuantity)
 if(manifest.publicCatalog){
   const catalog=manifest.publicCatalog
   assert(catalog.dir.startsWith(root+'/') && realpathSync(process.env.PRODUCT_MEDIA_UPLOAD_DIR)===catalog.dir)
   assert.deepEqual(await recordMedia(catalog.dir),catalog.manifest)
   const {verifyCatalogMedia}=await import('./catalog-media-recovery.mjs')
   await verifyCatalogMedia(base.origin,catalog.proof)
 }
 assert.deepEqual(recordSqlite(db),manifest.record,'Read-only boot/probes changed restored database rows or schema')
 assert.deepEqual(await recordMedia(media),manifest.mediaManifest,'Read-only boot/probes changed restored private media')
 console.log('PASS restored exact candidate booted and served preserved approved product stock; full row/schema and associated private media hashes unchanged')
}finally{db.close()}
