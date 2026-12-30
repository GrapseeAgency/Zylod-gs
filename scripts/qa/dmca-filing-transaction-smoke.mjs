import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
const base=new URL(process.env.QA_BASE||''),file=(process.env.DATABASE_URL||'').slice(5)
const root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password||!file.startsWith(root+sep)||realpathSync(file)!==file)throw Error('Own disposable file and loopback API required.')
const db=new PrismaClient(), input={complainantName:'Synthetic claimant',complainantEmail:'fixture@example.invalid',infringingUrl:'https://listing.example.invalid/item',copyrightOwner:'Fixture rights holder',copyrightWorkDesc:'Synthetic workflow fixture, not a real claim.',declarationSigned:true}
const submit=async(data)=>{const r=await fetch(base+'api/legal/dmca',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});return {status:r.status,...await r.json()}}
try{
 assert.equal(await db.dmcaReports.count(),0);assert.equal(await db.contactSubmissions.count(),0)
 await db.$executeRawUnsafe("CREATE TRIGGER disposable_decline_queue BEFORE INSERT ON contactSubmissions WHEN NEW.category='dmca' BEGIN SELECT RAISE(ABORT,'synthetic queue unavailable'); END")
 const failed=await submit(input)
 assert.equal(failed.status,500)
 const remaining=await db.dmcaReports.count();assert.equal(remaining,process.env.QA_DMCA_BEFORE?1:0)
 await db.$executeRawUnsafe('DROP TRIGGER disposable_decline_queue')
 const falseDeclaration=await submit({...input,declarationSigned:'false'})
 if(process.env.QA_DMCA_BEFORE){assert.equal(falseDeclaration.status,201);assert.match(falseDeclaration.message,/72/);console.log('BASELINE: failed queue left one orphan claim, text false was accepted, response promised 72 hours.')}
 else{
  assert.equal(falseDeclaration.status,400)
  const valid=await submit(input);assert.equal(valid.status,201);assert(valid.data.reportId);assert.equal(valid.data.ticketRef,'DMCA-'+valid.data.reportId.slice(-8).toUpperCase())
  assert.equal(valid.data.status,'pending');assert(!/72|email sent|enforcement/i.test(valid.message))
  assert.equal(await db.dmcaReports.count(),1);assert.equal(await db.contactSubmissions.count(),1)
  const queued=await db.contactSubmissions.findFirstOrThrow();assert(queued.subject.includes(valid.data.ticketRef));assert(!/72|email sent|enforcement/i.test(queued.message))
  console.log('PASS: actual queue failure rolled back original claim; text false refused; one valid guest filing, one internal intake record, same actual reference, no promised timeline, notice delivery or decision.')
 }
}finally{await db.$disconnect()}
