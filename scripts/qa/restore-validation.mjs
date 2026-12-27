/**
 * Local/staging proof only. Never runs against the live DB. Source opened
 * read-only; creates a new independent backup and restore under os.tmpdir().
 */
import {DatabaseSync, backup} from 'node:sqlite'
import {mkdtemp, cp, readdir, readFile, lstat, realpath} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.NODE_ENV==='production') throw Error('Isolated test-only restore required')
const source=await realpath(process.argv[2]??'')
const media=process.argv[3]?await realpath(process.argv[3]):null
const dir=await mkdtemp(path.join(tmpdir(),'zylod-restore-proof-'))
const backupFile=path.join(dir,'backup.db')
const restoredFile=path.join(dir,'restored.db')
const hash=b=>createHash('sha256').update(b).digest('hex')
function record(db){
 const integrity=db.prepare('PRAGMA integrity_check').all();assert.deepEqual(integrity.map(r=>r.integrity_check),['ok'])
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0)
 const counts={}
 const digests={}
 for(const name of ['users','products','orders','subOrders','orderItems','payments','wallets','walletTransactions','sellerVerificationDocuments']){
   const rows=db.prepare('SELECT * FROM "'+name+'" ORDER BY id').all()
   counts[name]=rows.length;digests[name]=hash(JSON.stringify(rows))
 }
 return {counts,digests}
}
async function files(root,relative=''){
 const entries=await readdir(path.join(root,relative))
 const result=[]
 for(const name of entries.sort()){
   const next=path.join(relative,name), p=path.join(root,next), st=await lstat(p)
   if(st.isSymbolicLink()) throw Error('Symlinks are not supported in this test fixture')
   if(st.isDirectory()) result.push(...await files(root,next))
   else if(st.isFile()) result.push([next,hash(await readFile(p))])
 }
 return result
}
const db=new DatabaseSync(source,{readOnly:true})
try{
 const expected=record(db)
 assert(expected.counts.users>0 && expected.counts.orders>0,'Fixture needs a real synthetic order, not an empty schema')
 await backup(db,backupFile)
 await cp(backupFile,restoredFile,{force:false,errorOnExist:true})
 const check=new DatabaseSync(restoredFile,{readOnly:true})
 try{assert.deepEqual(record(check),expected)}finally{check.close()}
 if(media){
   const manifest=await files(media)
   assert(manifest.length>0,'Provide real synthetic media')
   await cp(media,path.join(dir,'media-backup'),{recursive:true})
   await cp(path.join(dir,'media-backup'),path.join(dir,'media-restored'),{recursive:true})
   assert.deepEqual(await files(path.join(dir,'media-restored')),manifest)
   console.log('PASS synthetic media restored with identical hashes; files='+manifest.length)
 }
 console.log('PASS backup/restore integrity and row identity: '+JSON.stringify(expected.counts))
 console.log('Restored test database: '+restoredFile)
}finally{db.close()}
