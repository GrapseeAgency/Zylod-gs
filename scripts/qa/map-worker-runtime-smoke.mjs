// Exact installed MapLibre worker and sibling runtime proof against the
// local production application. No external map provider or real GPS.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password)throw Error('Disposable local map runtime verification only')
const packageDir=resolve('node_modules/maplibre-gl')
const {version}=JSON.parse(await readFile(resolve(packageDir,'package.json'),'utf8'))
const files=['maplibre-gl-worker.mjs','maplibre-gl-shared.mjs']
for(const file of files){
 const response=await fetch(new URL(`/map-runtime/${encodeURIComponent(version)}/${file}`,base))
 assert.equal(response.status,200)
 assert.match(response.headers.get('content-type')??'',/^text\/javascript/)
 assert(response.headers.get('cache-control')?.includes('immutable'))
 const bytes=Buffer.from(await response.arrayBuffer())
 assert(bytes.equals(await readFile(resolve(packageDir,'dist',file))))
 if(file===files[0])assert(bytes.toString().includes('./maplibre-gl-shared.mjs'),'Worker no longer imports the expected relative runtime; review package contract')
}
console.log('PASS same-origin version-bound MapLibre worker and relative shared runtime: exact installed executable bytes, JavaScript MIME and immutable versioned cache, no provider request.')
