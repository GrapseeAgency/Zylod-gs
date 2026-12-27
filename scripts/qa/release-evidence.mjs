// Emitted only after the verified web-CI production guards have succeeded.
// Contains no credentials, customer records or deployment approval.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile,writeFile,realpath} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const sha=process.env.GITHUB_SHA??''
if(process.env.GITHUB_ACTIONS!=='true'||!process.env.RUNNER_TEMP||!/^[a-f0-9]{40}$/i.test(sha)) throw Error('Verified CI candidate context required')
const git=(...args)=>execFileSync('git',args,{stdio:['ignore','pipe','pipe']}).toString().trim()
assert.equal(git('rev-parse','HEAD').toLowerCase(),sha.toLowerCase(),'Source head mismatches CI SHA')
assert.equal(git('status','--porcelain=v1','--untracked-files=normal'),'','Source checkout changed since the verified build')
const {BUNDLE_IDENTITY}=await import(pathToFileURL(resolve('src/generated/bundle-identity.ts')).href)
assert.equal(BUNDLE_IDENTITY.commit.toLowerCase(),sha.toLowerCase())
assert.equal(BUNDLE_IDENTITY.sourceTreeState,'clean');assert.equal(BUNDLE_IDENTITY.ciVerifiedCheckout,true)
const nextBuildId=(await readFile('.next/BUILD_ID','utf8')).trim()
assert(nextBuildId,'Missing production Next build identity')
const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex')
const lockfiles={}
for(const p of ['bun.lock','bun.lockb']){
 try{lockfiles[p]=await hash(p)}catch(e){if(e.code!=='ENOENT')throw e}
}
assert(Object.keys(lockfiles).length,'No Bun lockfile in verified checkout')
const out=join(await realpath(process.env.RUNNER_TEMP),'verified-web-candidate.json')
await writeFile(out,JSON.stringify({
 sourceCommit:sha, bundleIdentity:BUNDLE_IDENTITY, nextBuildId,
 schemaSha256:await hash('prisma/schema.prisma'),lockfileSha256:lockfiles,
 workflowRunId:process.env.GITHUB_RUN_ID??null,recordedAt:new Date().toISOString(),
 evidenceScope:'Built web candidate and isolated production-mode synthetic regression checks passed in this workflow',
 deployed:false, liveMarketplaceCertified:false, standaloneDeploymentPackage:false,
},null,2)+'\n',{flag:'wx',mode:0o600})
console.log('PASS verified web candidate evidence recorded for '+sha)
