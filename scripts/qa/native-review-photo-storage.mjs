// Starts no external communication: call only against a dedicated loopback DB/media root.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpath,readdir,rename,stat} from 'node:fs/promises'
import {PrismaClient} from '@prisma/client'
const base=new URL(process.env.QA_BASE||'');const root=await realpath(process.env.QA_TEMP||'')
assert.equal(base.hostname,'127.0.0.1');assert(root.startsWith('/tmp/zylod-review-photo-'));assert.equal(process.env.DATABASE_URL,'file:'+root+'/db.sqlite');assert.equal(process.env.UPLOAD_DIR,root+'/public-media')
const db=new PrismaClient(), bytes=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDjqKKK9w8U/9k=','base64')
const json=async(r)=>{const b=await r.json();assert(r.ok,b.error||String(r.status));return b}
try {
  const startingReviews=await db.reviews.count();const p=await db.products.findFirstOrThrow({where:{isActive:true,isApproved:true},select:{id:true}})
  const email='photo-'+randomUUID()+'@example.invalid', password='Disposable!'+randomUUID()
  const post=(path,data)=>fetch(new URL(path,base),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  await json(await post('/api/auth/register',{email,password,userType:'buyer',authProvider:'email',fullName:'Disposable photo QA'}))
  const login=await json(await post('/api/auth/login',{email,password}))
  const key=randomUUID()
  async function send(id,body=bytes,k=key) {
    const form=new FormData();form.set('file',new Blob([body],{type:'image/jpeg'}),'prepared.jpg');form.set('productId',id)
    return fetch(new URL('/api/uploads/review-media',base),{method:'POST',headers:{Authorization:'Bearer '+login.token,...(k?{'Idempotency-Key':k}:{})},body:form})
  }
  const files=()=>readdir(process.env.UPLOAD_DIR)
  const first=await send('no-such-listed-product');assert.equal(first.status,400);assert.equal((await files()).length,0)
  const pair=await Promise.all([send(p.id),send(p.id)])
  assert.deepEqual(pair.map(x=>x.status).sort(),[200,201])
  const [a,b]=await Promise.all(pair.map(json));assert.deepEqual(a.data,b.data)
  const info=a.data; assert.equal(info.productId,p.id);assert.equal(info.uploadKey,key);assert.equal(info.uploadedBy,login.user.id);assert.equal(info.type,'image/jpeg');assert.equal(info.size,bytes.length)
  assert.equal((await files()).length,1)
  const fetchPhoto=(url,opts)=>fetch(new URL(url,base),opts)
  const read=await fetchPhoto(info.url);assert.equal(read.status,200);assert.equal(read.headers.get('content-type'),'image/jpeg');assert.deepEqual(Buffer.from(await read.arrayBuffer()),bytes)
  const head=await fetchPhoto(info.url,{method:'HEAD'});assert.equal(head.status,200);assert.equal(Number(head.headers.get('content-length')),bytes.length)
  const different=Buffer.from(bytes);different[different.length-5]^=1
  const changed=await send(p.id,different);assert.equal(changed.status,409);assert.equal((await files()).length,1)
  const legacy=await send(p.id,bytes,null);assert.equal(legacy.status,201);const old=(await json(legacy)).data
  const oldRead=await fetchPhoto(old.url);assert.equal(oldRead.status,200);assert.deepEqual(Buffer.from(await oldRead.arrayBuffer()),bytes)
  await rename(process.env.UPLOAD_DIR,root+'/saved-media')
  try {
    assert.equal((await fetchPhoto(info.url)).status,503);assert.equal((await send(p.id)).status,503)
    assert.equal(await stat(process.env.UPLOAD_DIR).catch(()=>null),null)
  } finally { await rename(root+'/saved-media',process.env.UPLOAD_DIR) }
  assert.equal((await fetchPhoto(info.url)).status,200);assert.equal(await db.reviews.count(),startingReviews)
  console.log('PASS canonical product checked before bytes; two simultaneous same-key photos one file; exact buyer/product/type/size receipt; GET/HEAD identical JPEG; changed bytes no overwrite; legacy URL still reads; absent mounted directory not created; no review was posted.')
} finally {await db.$disconnect()}
