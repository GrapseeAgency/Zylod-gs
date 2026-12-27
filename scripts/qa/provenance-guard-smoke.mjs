// Test-only Git checkout fixture; never mutates the actual project checkout.
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync,execFileSync} from 'node:child_process'
const root=mkdtempSync(join(tmpdir(),'zylod-web-provenance-fixture-'))
const output=mkdtempSync(join(tmpdir(),'zylod-web-evidence-fixture-'))
const script=resolve(dirname(fileURLToPath(import.meta.url)),'..','generate-bundle-identity.mjs')
const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:['ignore','pipe','pipe']}).toString().trim()
try{
 mkdirSync(join(root,'scripts'));mkdirSync(join(root,'src'));mkdirSync(join(root,'android','app'),{recursive:true})
 copyFileSync(script,join(root,'scripts','generate-bundle-identity.mjs'))
 copyFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'release-evidence.mjs'),join(root,'scripts','release-evidence.mjs'))
 mkdirSync(join(root,'prisma'))
 writeFileSync(join(root,'prisma','schema.prisma'),'// Disposable provenance fixture, not a real schema\n')
 writeFileSync(join(root,'bun.lock'),'synthetic lock fixture\n')
 writeFileSync(join(root,'.gitignore'),'src/generated/bundle-identity.ts\n.next/\n')
 writeFileSync(join(root,'src','fixture.ts'),'export const fixture = 1\n')
 writeFileSync(join(root,'android','app','build.gradle.kts'),'versionName = "0.0.1"\n')
 git('init','-q');git('add','.');git('-c','user.name=Synthetic QA','-c','user.email=fixture@example.invalid','commit','-qm','Disposable source identity fixture')
 const sha=git('rev-parse','HEAD')
 const env={...process.env,GITHUB_SHA:sha,ZYLOD_REQUIRE_CLEAN_WEB_BUILD:'1'}
 delete env.ZYLOD_WEB_COMMIT
 const run=extra=>spawnSync(process.execPath,['scripts/generate-bundle-identity.mjs'],{cwd:root,env:{...env,...extra},encoding:'utf8'})
 const file=join(root,'src','generated','bundle-identity.ts')
 const first=run({});assert.equal(first.status,0,first.stderr);const identity=readFileSync(file,'utf8')
 assert(identity.includes('commit: '+JSON.stringify(sha)))
 assert(identity.includes('sourceTreeState: "clean"'));assert(identity.includes('ciVerifiedCheckout: true'))
 assert.notEqual(run({GITHUB_SHA:'0'.repeat(40)}).status,0)
 assert.notEqual(run({ZYLOD_WEB_COMMIT:'0'.repeat(40)}).status,0)
 writeFileSync(join(root,'src','fixture.ts'),'export const fixture = 2\n')
 assert.notEqual(run({}).status,0);git('restore','src/fixture.ts')
 writeFileSync(join(root,'src','untracked.ts'),'export const unexpected = true\n')
 assert.notEqual(run({}).status,0);rmSync(join(root,'src','untracked.ts'))
 assert.equal(run({}).status,0)
 mkdirSync(join(root,'.next'))
 writeFileSync(join(root,'.next','BUILD_ID'),'synthetic-build-id')
 const record=()=>spawnSync(process.execPath,['scripts/release-evidence.mjs'],{cwd:root,env:{...env,GITHUB_ACTIONS:'true',RUNNER_TEMP:output,GITHUB_RUN_ID:'synthetic-fixture'},encoding:'utf8'})
 const emitted=record();assert.equal(emitted.status,0,emitted.stderr)
 const manifest=JSON.parse(readFileSync(join(output,'verified-web-candidate.json'),'utf8'))
 assert.equal(manifest.sourceCommit,sha);assert.equal(manifest.bundleIdentity.ciVerifiedCheckout,true);assert.equal(manifest.nextBuildId,'synthetic-build-id')
 assert.match(manifest.schemaSha256,/^[a-f0-9]{64}$/);assert.match(manifest.lockfileSha256['bun.lock'],/^[a-f0-9]{64}$/)
 assert.equal(manifest.deployed,false);assert.equal(manifest.liveMarketplaceCertified,false);assert.equal(manifest.standaloneDeploymentPackage,false)
 rmSync(join(output,'verified-web-candidate.json'))
 writeFileSync(join(root,'src','fixture.ts'),'export const changed = true\n')
 assert.notEqual(record().status,0)
 console.log('PASS exact clean web checkout identity and candidate evidence; reject mismatched SHA/override and tracked/untracked source changes')
}finally{rmSync(root,{recursive:true,force:true});rmSync(output,{recursive:true,force:true})}
