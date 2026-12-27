/** Disposable staging-copy validation only. Source opened read-only; all
 * outputs are new, separate temporary files. No live DB or unknown media. */
import {DatabaseSync,backup} from 'node:sqlite'
import {mkdtemp,cp,realpath,chmod,writeFile} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {recordSqlite,recordMedia,checkPrivateMediaReferences} from './sqlite-restore-record.mjs'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.NODE_ENV==='production')throw Error('Isolated test-only restore required')
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?await realpath(process.env.RUNNER_TEMP):'/tmp'
const source=await realpath(process.argv[2]??'')
const media=process.argv[3]?await realpath(process.argv[3]):null
const output=process.argv[4]?path.resolve(process.argv[4]):null
if(!source.startsWith(root+'/')||!media||!media.startsWith(root+'/')||(output&&!output.startsWith(root+'/')))throw Error('Explicit disposable DB and associated private media under the test root required')
const dir=await mkdtemp(path.join(root,'zylod-restore-proof-'))
const backupFile=path.join(dir,'backup.db'),restoredFile=path.join(dir,'restored.db'),restoredMedia=path.join(dir,'media-restored')
const db=new DatabaseSync(source,{readOnly:true})
try{
 const expected=recordSqlite(db)
 assert(expected.counts.users>0&&expected.counts.orders>0,'Fixture needs a real synthetic order')
 const mediaManifest=await recordMedia(media)
 assert(mediaManifest.length>0,'Fixture needs associated synthetic private media')
 const refs=checkPrivateMediaReferences(db,mediaManifest)
 assert(refs.privateReferences>0,'Use the actual associated private media of a verified synthetic supplier fixture')
 assert.equal(refs.missing,0,'Missing DB-linked private media in backup source')
 await backup(db,backupFile)
 await cp(backupFile,restoredFile,{force:false,errorOnExist:true})
 const check=new DatabaseSync(restoredFile,{readOnly:true})
 try{assert.deepEqual(recordSqlite(check),expected)}finally{check.close()}
 await cp(media,path.join(dir,'media-backup'),{recursive:true,errorOnExist:true,force:false})
 await cp(path.join(dir,'media-backup'),restoredMedia,{recursive:true,errorOnExist:true,force:false})
 await chmod(restoredMedia,0o700)
 assert.deepEqual(await recordMedia(restoredMedia),mediaManifest)
 if(output)await writeFile(output,JSON.stringify({restoredDatabase:restoredFile,restoredMediaDir:restoredMedia,record:expected,mediaManifest}),{flag:'wx',mode:0o600})
 console.log('PASS complete SQLite schema/row and associated private media restore; tables='+Object.keys(expected.counts).length+' files='+mediaManifest.length+' orders='+expected.counts.orders+' payments='+(expected.counts.payments??0))
 console.log('Restored test database: '+restoredFile)
}finally{db.close()}
