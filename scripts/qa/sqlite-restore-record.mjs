// Read-only deterministic snapshot inventory for disposable restore/preflight.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {readdir,lstat} from 'node:fs/promises'
import path from 'node:path'
export const ident = name => '"' + String(name).replaceAll('"','""') + '"'
const digest = value => createHash('sha256').update(value).digest('hex')
const json = value => JSON.stringify(value,(_key,v)=>
 typeof v==='bigint'?{integer:v.toString()}:v instanceof Uint8Array?{bytes:Buffer.from(v).toString('base64')}:v)
export function assertSqliteIntegrity(db) {
 const integrity=db.prepare('PRAGMA integrity_check').all()
 assert.deepEqual(integrity.map(r=>r.integrity_check),['ok'],'SQLite integrity check failed')
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0,'SQLite foreign-key check failed')
}
export function recordSqlite(db) {
 assertSqliteIntegrity(db)
 const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' OR name='sqlite_sequence' ORDER BY type,name").all()
 const counts={}, digests={}
 for(const {name} of schema.filter(r=>r.type==='table')){
  const info=db.prepare('PRAGMA table_info('+ident(name)+')').all()
  const primary=info.filter(c=>c.pk).sort((a,b)=>a.pk-b.pk)
  const order=(primary.length?primary:info).map(c=>ident(c.name)).join(',')
  const statement=db.prepare('SELECT * FROM '+ident(name)+(order?' ORDER BY '+order:''))
  statement.setReadBigInts(true)
  const hash=createHash('sha256');let count=0
  for(const row of statement.iterate()){hash.update(json(row));hash.update('\n');count++}
  counts[name]=count;digests[name]=hash.digest('hex')
 }
 return {schemaDigest:digest(json(schema)),counts,digests}
}
async function hashFile(p){
 const h=createHash('sha256')
 for await(const chunk of createReadStream(p))h.update(chunk)
 return h.digest('hex')
}
export async function recordMedia(root,relative=''){
 const entries=await readdir(path.join(root,relative))
 const result=[]
 for(const name of entries.sort()){
  const next=path.join(relative,name),p=path.join(root,next),st=await lstat(p)
  if(st.isSymbolicLink())throw Error('Symlinks are not allowed in a private staging media snapshot')
  if(st.isDirectory())result.push(...await recordMedia(root,next))
  else if(st.isFile())result.push([next,await hashFile(p)])
  else throw Error('Non-regular file in a private staging media snapshot')
 }
 return result
}
/** Check referenced private verification files are in this database's own
 * media snapshot. Historical non-private references need operator review. */
export function checkPrivateMediaReferences(db, manifest) {
 const names=new Set(manifest.map(([name])=>name))
 const rows=db.prepare('SELECT fileUrl FROM sellerVerificationDocuments WHERE fileUrl IS NOT NULL').all()
 let privateReferences=0,missing=0,legacy=0
 for(const row of rows){
  if(typeof row.fileUrl!=='string'||!row.fileUrl.startsWith('private-kyc:')){legacy++;continue}
  privateReferences++
  const name=row.fileUrl.slice('private-kyc:'.length)
  if(!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name)||!names.has(name))missing++
 }
 return {privateReferences,missing,legacy}
}
