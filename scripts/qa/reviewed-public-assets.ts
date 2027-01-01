// Only local, synthetic image/video and disposable accounts. No external media or production service.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'
const seed=execFileSync('bun',['scripts/qa/buyer-saved-register-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1]
if(!dir)throw Error('Dedicated fixture required')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite';process.env.PUBLIC_CATALOG_ASSET_DIR=dir+'/catalog-volume';mkdirSync(process.env.PUBLIC_CATALOG_ASSET_DIR)
const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8')),keep=process.argv.includes('--serve')
const [{db},{NextRequest},{createSession},{assetHttp},{serveProductMedia}]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/lib/auth'),import('../../src/lib/reviewed-public-asset-http'),import('../../src/lib/product-media-storage')])
const srv=Bun.serve({hostname:'127.0.0.1',port:keep?Number(process.env.QA_PORT??3461):0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname.split('/');if(p[1]==='uploads')return serveProductMedia(r,p[2] as 'products'|'videos',p[3]);return assetHttp(r,r.method==='POST')}})
try{
 const sp=await db.supplierProfiles.update({where:{userId:'merchant'},data:{verificationStatus:'approved'}})
 await db.users.create({data:{id:'other-uploader',userType:'supplier',authProvider:'email'}});actors['other-uploader']=await createSession('other-uploader')
 await db.supplierProfiles.create({data:{...Object.fromEntries(Object.entries(sp).filter(([k])=>!['id','userId','createdAt','updatedAt'].includes(k))),userId:'other-uploader',companyName:'Second synthetic uploader'} as any})
 const input=await sharp({create:{width:48,height:36,channels:3,background:{r:25,g:175,b:145}}}).jpeg().withMetadata({exif:{IFD0:{Artist:'Private fixture name'}}}).toBuffer()
 writeFileSync(dir+'/photo.jpg',input)
 execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=green:s=48x36:r=2:d=1','-map_metadata','-1','-an','-c:v','libx264','-pix_fmt','yuv420p',dir+'/silent.mp4'])
 const movie=readFileSync(dir+'/silent.mp4')
 const base='/api/uploads/product-media',key='original-catalog-image-key',vkey='original-catalog-video-key'
 const get=async(k:string,who='merchant')=>{const r=await fetch(new URL(base+'/receipt',srv.url),{headers:{...(who?{Authorization:'Bearer '+actors[who]}:{}),'Idempotency-Key':k}});return{s:r.status,j:await r.json()}}
 const post=async(k:string,bytes:Buffer=input,type='image/jpeg',who='merchant',confirm=true)=>{
  const f=new FormData();f.append('file',new Blob([new Uint8Array(bytes)],{type}),'private-original-fixture-name.'+(type==='video/mp4'?'mp4':'jpg'));const r=await fetch(new URL(base+'/file',srv.url),{method:'POST',headers:{...(who?{Authorization:'Bearer '+actors[who]}:{}),'Idempotency-Key':k,...confirm?{'X-Confirm-Public-Asset':'true'}:{}},body:f});return{s:r.status,j:await r.json()}
 }
 assert.equal((await get(key)).s,404);assert.equal((await post(key,input,'image/jpeg','merchant',false)).s,428);assert.equal((await post(key,input,'image/jpeg','owner')).s,403)
 const counts=async()=>[await db.products.count(),await db.productVideos.count(),await db.orders.count(),await db.payments.count()]
 const before=await counts(),pair=await Promise.all([post(key),post(key)]);assert.deepEqual(pair.map(x=>x.s).sort(),[201,409],JSON.stringify(pair))
 const orig=(await get(key)).j.data;assert.equal(orig.ownerId,'merchant');assert.equal(orig.supplierProfileId,sp.id);assert.equal(orig.inputSizeBytes,input.length);assert.equal(orig.processing,'image_normalized_metadata_removed');assert.equal(orig.listingAttached,false);assert(!JSON.stringify(orig).includes('private-original-fixture-name'));assert(!JSON.stringify(orig).includes('Private fixture name'))
 const publicUrl=new URL(orig.url,srv.url),raw=await fetch(publicUrl);assert.equal(raw.status,200);const img=Buffer.from(await raw.arrayBuffer()),meta=await sharp(img).metadata();assert.equal(meta.width,48);assert.equal(meta.height,36);assert.equal(meta.exif,undefined);assert.equal(orig.sizeBytes,img.length)
 assert.equal((await get(key,'other-uploader')).s,404);assert.equal((await get(key,'')).s,401);assert.equal((await post(key,movie,'video/mp4')).s,409)
 const v=await post(vkey,movie,'video/mp4');assert.equal(v.s,201,JSON.stringify(v.j));assert.equal(v.j.data.processing,'original_video_metadata_may_remain')
 const vr=await fetch(new URL(v.j.data.url,srv.url),{headers:{Range:'bytes=0-15'}});assert.equal(vr.status,206);assert.deepEqual(Buffer.from(await vr.arrayBuffer()),movie.subarray(0,16))
 const head=await fetch(new URL(v.j.data.url,srv.url),{method:'HEAD'});assert.equal(head.status,200);assert.equal(Number(head.headers.get('Content-Length')),movie.length)
 await db.supplierProfiles.update({where:{id:sp.id},data:{verificationStatus:'pending'}})
 assert.equal((await post('after-eligibility-changed')).s,403);assert.equal((await fetch(publicUrl)).status,404);assert.deepEqual((await get(key)).j.data,orig)
 await db.supplierProfiles.update({where:{id:sp.id},data:{verificationStatus:'approved'}})
 const saved=process.env.PUBLIC_CATALOG_ASSET_DIR;process.env.PUBLIC_CATALOG_ASSET_DIR=dir+'/missing-volume';assert.equal((await post('missing-disk-catalog-asset')).s,503);assert.equal((await get('missing-disk-catalog-asset')).s,404);process.env.PUBLIC_CATALOG_ASSET_DIR=saved
 assert.deepEqual(await counts(),before);assert.equal(await db.auditLogs.count({where:{action:'public_catalog_asset_filed'}}),2);assert.equal(readdirSync(saved+'/reviewed-catalog-files').length,2)
 writeFileSync(dir+'/actors.json',JSON.stringify(actors),{mode:0o600});writeFileSync(dir+'/public-assets.json',JSON.stringify({key,vkey,original:orig,video:v.j.data,publicFiles:dir+'/catalog-volume'}),{mode:0o600});console.log('PASS independent local buyer/seller refusal, same-key race, cold owner-only original, anonymous JPEG without EXIF, actual silent MP4 range/HEAD, suspension withholds public bytes, retained original, unavailable mount, no listing attachment or financial mutation.');console.log('Disposable fixture:',dir)
 if(keep)await new Promise(()=>{})
}finally{srv.stop(true);await db.$disconnect()}
