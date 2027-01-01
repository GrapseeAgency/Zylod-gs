// A public download is not a permit to attach the other shop's managed original to one's catalog.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const seed=execFileSync('bun',['scripts/qa/reviewed-public-assets.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1];if(!dir)throw Error('Disposable file and listing fixture required')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite';const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8')),assets=JSON.parse(readFileSync(dir+'/public-assets.json','utf8'));process.env.PUBLIC_CATALOG_ASSET_DIR=assets.publicFiles
const [{db},{NextRequest},rev,write,attach,receipt]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/app/api/supplier/products/review/route'),import('../../src/app/api/supplier/products/route'),import('../../src/app/api/supplier/products/[id]/videos/route'),import('../../src/app/api/supplier/products/receipt/route')])
const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname.split('/');return p.at(-1)==='videos'?attach.POST(r,{params:Promise.resolve({id:p[4]})}):p.at(-1)==='review'?rev.POST(r):p.at(-1)==='receipt'?receipt.GET(r):write.POST(r)}})
try{
 const base='/api/supplier/products',body={categoryId:'woven',name:'Synthetic media listing',description:'Confirmed fixture only',unit:'pcs',moq:1,basePrice:21,stockQuantity:6,priceTiers:[],images:[{imageUrl:assets.original.url,sortOrder:0}],videos:[{url:assets.video.url}],thumbnailUrl:assets.original.url}
 const call=async(path:string,user:string,b?:object,key?:string,revision?:string)=>{const r=await fetch(new URL(path,server.url),{method:b?'POST':'GET',headers:{Authorization:'Bearer '+actors[user],...key?{'Idempotency-Key':key}:{},...revision?{'X-Listing-Review':revision}:{},...b?{'Content-Type':'application/json'}:{}},...b?{body:JSON.stringify(b)}:{}});return{s:r.status,j:await r.json()}}
 const before=await db.products.count(),other='other-uploader',k='approved-listing-assets-original'
 assert.equal((await call(base+'/review',other,body)).s,422);assert.equal((await call(base,other,body)).s,422);assert.equal(await db.products.count(),before)
 const preview=await call(base+'/review','merchant',body);assert.equal(preview.s,200,JSON.stringify(preview.j));const made=await call(base+'/file','merchant',body,k,preview.j.data.reviewRevision);assert.equal(made.s,201,JSON.stringify(made.j))
 assert.equal(made.j.data.isApproved,false);assert.equal(made.j.data.images[0].imageUrl,assets.original.url);assert.equal(made.j.data.videos[0].videoUrl,assets.video.url);assert.equal((await call(base+'/receipt','merchant',undefined,k)).j.data.thumbnailUrl,assets.original.url)
 const otherProfile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:other}});const neighbor=await db.products.create({data:{supplierId:otherProfile.id,categoryId:'woven',name:'Neighbor fixture',slug:'neighbor-media-fixture',description:'Untouched',basePrice:25,stockQuantity:2}})
 const denied=await call(base+'/'+neighbor.id+'/videos',other,{videoUrl:assets.video.url});assert.equal(denied.s,422,JSON.stringify(denied.j));assert.equal(await db.productVideos.count({where:{productId:neighbor.id}}),0)
 assert.equal(await db.orders.count(),1);assert.equal(await db.payments.count(),0);console.log('PASS own previously confirmed public assets link only on separate reviewed filing; another approved shop cannot attach those managed gallery assets in a new listing or add-video action. No order/payment.');console.log('Disposable fixture:',dir)
}finally{server.stop(true);await db.$disconnect()}
