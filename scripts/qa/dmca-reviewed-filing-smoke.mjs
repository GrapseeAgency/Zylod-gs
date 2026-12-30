import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
const base=new URL(process.env.QA_BASE||''), replica=new URL(process.env.QA_OTHER_BASE||''),file=(process.env.DATABASE_URL||'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
for(const site of [base,replica])if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||site.protocol!=='http:'||!['localhost','127.0.0.1'].includes(site.hostname)||site.pathname!=='/'||site.search||site.hash||site.password||site.username||!file.startsWith(root+sep)||realpathSync(file)!==file)throw Error('Disposable two-process loopback fixture required.')
assert.notEqual(base.origin,replica.origin)
const db=new PrismaClient(),path='/api/legal/dmca/filings'
async function call(url,{token,method='GET',body,key,origin=base.origin}={}){const r=await fetch(origin+url,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});return {status:r.status,...await r.json()}}
async function account(role){const r=await call('/api/auth/register',{method:'POST',body:{userType:role,authProvider:'email',email:randomUUID()+'@example.invalid',password:'Synthetic!'+randomUUID(),fullName:'Local test operator',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})}});assert.equal(r.status,201);return r}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kY9sAAAAASUVORK5CYII=','base64')
const core={complainantName:'Synthetic claimant',complainantEmail:'fixture@example.invalid',copyrightOwner:'Synthetic owner',infringingUrl:'https://listing.example.invalid/item',copyrightWorkDesc:'Synthetic test filing only.',declarationSigned:true}
const fill=(input,file=png,mime='image/png')=>{const f=new FormData();f.set('filing',JSON.stringify(input));if(file)f.set('evidence',new Blob([file],{type:mime}),'private-fixture');return f}
const refs=(p,language)=>({id:p.id,version:p.version,revisionId:p.revisionId,language})
try{
 assert.equal(await db.dmcaReports.count(),0);assert.equal(await db.legalDocuments.count(),0)
 const admin=await account('admin'),claimant=await account('buyer'),colleague=await account('buyer'),token=claimant.token,key=randomUUID()
 const submit=(input,k=key,file=png,origin=base.origin)=>call(path,{method:'POST',token,body:fill(input,file),key:k,origin})
 const lookup=(k=key,t=token)=>call(path+'/receipt',{token:t,key:k})
 assert.equal((await call(path)).code,'publication_unavailable');assert.equal((await lookup()).status,404)
 const publish=async(type,patch={})=>{const r=await call('/api/admin/legal/'+type,{token:admin.token,method:'PUT',body:{titleEn:'Fixture '+type,titleBn:null,contentEn:'Local test publication A: '+type,contentBn:null,version:'fixture-1',effectiveDate:'2020-01-01T00:00:00.000Z',isActive:true,...patch}});assert.equal(r.status,200,JSON.stringify(r));return r.data}
 await publish('dmca_policy',{contentBn:'বাংলা পরীক্ষার নথি'});await publish('dmca_declaration',{effectiveDate:'2099-01-01T00:00:00.000Z'});assert.equal((await call(path)).status,503)
 await publish('dmca_declaration');const pubs=await call(path);assert.equal(pubs.status,200);assert.equal(pubs.data.evidence.maxFiles,1);assert.equal(pubs.data.declaration.contentBn,null)
 const draft={...core,policy:refs(pubs.data.policy,'bn'),declaration:refs(pubs.data.declaration,'en')}
 assert.equal((await submit({...draft,recoverOnly:true})).code,'filing_not_found');assert.equal((await call(path,{method:'POST',body:fill(draft),key})).status,401)
 assert.equal((await submit({...draft,declaration:{...draft.declaration,language:'bn'}})).code,'invalid_filing')
 assert.equal((await submit(draft,key,Buffer.from('Fixture is plain text.'))).status,400)
 await publish('dmca_declaration',{contentEn:'Local test publication B.'})
 assert.equal((await submit(draft)).code,'publication_changed')
 const pubB=(await call(path)).data.declaration
 assert.equal(pubB.id,draft.declaration.id);assert.equal(pubB.version,draft.declaration.version);assert.notEqual(pubB.revisionId,draft.declaration.revisionId)
 const reviewed={...draft,declaration:refs(pubB,'en')}
 assert.equal(await db.dmcaReports.count(),0);assert.equal(await db.acknowledgedPolicyRevisions.count(),0)
 const [a,b]=await Promise.all([submit(reviewed),submit(reviewed,key,png,replica.origin)]);assert.deepEqual([a.status,b.status].sort(),[200,201],JSON.stringify([a,b]));assert.deepEqual(a.data,b.data)
 const receipt=a.data,reportPath='/api/legal/dmca/'+receipt.reportId;assert.equal(receipt.ticketRef,'DMCA-'+receipt.reportId.slice(-8).toUpperCase());assert.equal(receipt.status,'pending');assert.equal(receipt.evidence.url,reportPath+'/evidence');assert.equal(receipt.evidence.sizeBytes,png.length)
 assert.equal(await db.dmcaReports.count(),1);assert.equal(await db.contactSubmissions.count(),1);assert.equal(await db.dmcaFilingReceipts.count(),1);assert.equal(await db.acknowledgedPolicyRevisions.count(),2)
 assert.equal((await call(reportPath,{token:admin.token})).data.filingUrl,reportPath+'/filing');assert.deepEqual((await lookup()).data,receipt);assert.equal((await lookup(key,colleague.token)).status,404)
 assert.equal((await call(reportPath+'/filing',{token:colleague.token})).status,404);assert.equal((await call(reportPath+'/filing')).status,401)
 for(const t of [token,admin.token]){const r=await fetch(base.origin+receipt.evidence.url,{headers:{Authorization:'Bearer '+t}});assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.equal(r.headers.get('Content-Type'),'image/png');assert.deepEqual(Buffer.from(await r.arrayBuffer()),png)}
 assert.equal((await call(receipt.evidence.url,{token:colleague.token})).status,404)
 await db.dmcaReports.update({where:{id:receipt.reportId},data:{status:'under_review'}})
 await publish('dmca_declaration',{isActive:false,contentEn:'Local test draft C.'});assert.equal((await call(path)).status,503)
 const saved=await call(reportPath+'/filing',{token});assert.equal(saved.data.current.status,'under_review');assert.equal(saved.data.receipt.status,'pending');assert.equal(saved.data.documents.declaration.contentEn,'Local test publication B.');assert.equal(saved.data.documents.policy.contentBn,'বাংলা পরীক্ষার নথি')
 assert.deepEqual((await submit({...reviewed,recoverOnly:true})).data,receipt)
 assert.equal((await submit({...reviewed,copyrightWorkDesc:'Other fixture.'})).code,'filing_changed')
 assert.equal((await submit(reviewed,key,null)).code,'filing_changed');assert(!JSON.stringify(receipt).includes(core.complainantEmail));assert(!JSON.stringify(receipt).includes(core.copyrightWorkDesc))
 await publish('dmca_declaration',{contentEn:'Local test publication B.'})
 const noEvidence=await submit(reviewed,randomUUID(),null,replica.origin);assert.equal(noEvidence.status,201);assert.equal(noEvidence.data.evidence,null)
 const noFile=await call('/api/legal/dmca/'+noEvidence.data.reportId+'/evidence',{token});assert.equal(noFile.status,404)
 assert.equal(await db.dmcaReports.count(),2);assert.equal(await db.contactSubmissions.count(),2);assert.equal(await db.dmcaFilingReceipts.count(),2)
 console.log('PASS: future/unpublished publication gate, language truth, in-place declaration change, invalid evidence, no-write recovery, two independent workers / one complete signed filing, original admin/claimant-only image, separate pending receipt and current status, old wording retained, same draft recovery after policy withdrawal, changed draft/image refused, optional image not invented. No real claims, external notices or calls.')
}finally{await db.$disconnect()}
