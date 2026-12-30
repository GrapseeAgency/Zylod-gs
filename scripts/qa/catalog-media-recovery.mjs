// Synthetic public media only. Never read an external URL or contact a supplier.
import assert from 'node:assert/strict'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {realpath,writeFile} from 'node:fs/promises'
import path from 'node:path'
import { verifyListingVideoLimit } from './listing-video-limit.mjs'
import { verifySavedCartTransfer } from './saved-cart-transfer.mjs'
import { verifyComparisonBuying } from './comparison-buying.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const mime = {photo:'image/png',clip:'video/webm'}

function localOrigin(url) {
  const base = new URL(url)
  assert(process.env.ZYLOD_QA_DISPOSABLE_DB === '1' && base.protocol === 'http:' &&
    ['127.0.0.1','localhost'].includes(base.hostname) && base.href === base.origin+'/')
  return base.origin
}

// The clip is an original synthesized single solid-color frame in WebM/VP9, not external media.
const clip = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAGyEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggETTbuMU6uEHFO7a1OsggGc7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEBEAAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAJiWgDgkLCBELqBEJqBAlWwhFW5gQESVMNn1HNz0WPAi2PFiAAAAAAAAAABZ8icRaOHRU5DT0RFUkSHj0xhdmMgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuMDQwMDAwMDAwAB9DtnWr54EAo6aBAACAgkmDQgAA8AD2ADgkHBhKAAAwYAAAE+/5AH////V8//8EABxTu2uRu4+zgQC3iveBAfGCAWzwgQM=','base64')

export async function prepareCatalogMedia({origin,seller,buyer,admin,categoryId}) {
  origin=localOrigin(origin)
  const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?await realpath(process.env.RUNNER_TEMP):'/tmp'
  const db=await realpath(process.env.DATABASE_URL.slice(5)), dir=await realpath(process.env.PRODUCT_MEDIA_UPLOAD_DIR)
  assert(process.env.DATABASE_URL==='file:'+db && db.startsWith(root+'/') && dir.startsWith(path.dirname(db)+'/'))
  const sharp=(await import('sharp')).default
  const png=await sharp(randomBytes(8*8*3),{raw:{width:8,height:8,channels:3}}).png().toBuffer()
  const proof={name:'Recovery '+randomUUID(),assets:{},unit:'pcs',bundleSize:12,moq:2,basePrice:74.5}
  for (const [key,bytes] of [['photo',png],['clip',clip]]) {
    const form=new FormData();form.append('file',new Blob([bytes],{type:mime[key]}),'synthetic.'+(key==='photo'?'png':'webm'))
    const r=await fetch(origin+'/api/uploads/product-media',{method:'POST',headers:{Authorization:'Bearer '+seller},body:form})
    assert.equal(r.status,200);const j=await r.json()
    assert.match(j.url,key==='photo'?/^\/uploads\/products\/[a-f0-9-]+\.png$/:/^\/uploads\/videos\/[a-f0-9-]+\.webm$/)
    proof.assets[key]={url:j.url,digest:digest(bytes),size:bytes.length}
  }
  const send=async(endpoint,token,body,method='POST')=>{
    const r=await fetch(origin+endpoint,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)})
    const j=await r.json();assert(r.ok,endpoint+' '+JSON.stringify(j));return j.data
  }
  const filter={name:proof.name,description:'Synthetic public media recovery item',categoryId,unit:proof.unit,bundleSize:proof.bundleSize,moq:proof.moq,basePrice:proof.basePrice,stockQuantity:7,images:[{imageUrl:proof.assets.photo.url,sortOrder:0}],videos:[{url:proof.assets.clip.url,title:'Synthetic clip',sortOrder:0}],variants:[],priceTiers:[]}
  const p=await send('/api/supplier/products',seller,filter)
  proof.id=p.id
  await send('/api/admin/products',admin,{productId:p.id,action:'approve',reason:'Disposable media recovery fixture'},'PATCH')
  await send('/api/products/recently-viewed',buyer,{productId:p.id})
  const history=await fetch(origin+'/api/products/recently-viewed?limit=8',{headers:{Authorization:'Bearer '+buyer}})
  assert.equal(history.status,200)
  const previous=(await history.json()).data.find(row=>row.product.id===p.id)?.product
  assert(previous);assert.equal(previous.bundleSize,12);assert.equal(previous.requiresVariant,false)
  assert.deepEqual([previous.purchaseTerms.available,previous.purchaseTerms.min,previous.purchaseTerms.goods],[true,74.5,149])
  await send('/api/wishlist',buyer,{productId:p.id})
  const wishlist=await fetch(origin+'/api/wishlist?limit=20',{headers:{Authorization:'Bearer '+buyer}})
  assert.equal(wishlist.status,200)
  const savedRow=(await wishlist.json()).data.find(row=>row.productId===p.id)
  const saved=savedRow?.product
  assert(saved);assert.equal(saved.bundleSize,12);assert.equal(saved.requiresVariant,false)
  assert.deepEqual([saved.purchaseTerms.available,saved.purchaseTerms.min,saved.purchaseTerms.goods],[true,74.5,149])
  await send('/api/wishlist/'+savedRow.id,buyer,{note:'Keep original recovery bundle'},'PATCH')
  const detailResponse=await fetch(origin+'/api/wishlist/'+savedRow.id,{headers:{Authorization:'Bearer '+buyer}})
  assert.equal(detailResponse.status,200)
  const savedDetail=(await detailResponse.json()).data
  assert.equal(savedDetail.note,'Keep original recovery bundle')
  assert.deepEqual([savedDetail.product.bundleSize,savedDetail.product.purchaseTerms.min,savedDetail.product.purchaseTerms.goods],[12,74.5,149])
  const comparisonItem=await send('/api/supplier/products',seller,{name:'Comparison kg '+randomUUID(),description:'Synthetic commercial comparison',categoryId,unit:'kg',moq:8.25,basePrice:10.5,stockQuantity:20,images:[],variants:[],priceTiers:[{minQty:8,maxQty:9,pricePerUnit:4.5}]})
  await send('/api/admin/products',admin,{productId:comparisonItem.id,action:'approve',reason:'Disposable comparison fixture'},'PATCH')
  await verifyComparisonBuying(origin,p.id,comparisonItem.id)
  await verifySavedCartTransfer(origin,buyer,p.id,comparisonItem.id)
  await verifyListingVideoLimit({origin,seller,categoryId})
  await verifyCatalogMedia(origin,proof)
  await writeFile(db+'.catalog-proof.json',JSON.stringify(proof),{flag:'wx',mode:0o600})
}

export async function verifyCatalogMedia(origin,proof) {
  origin=localOrigin(origin)
  const json=async endpoint=>{const r=await fetch(origin+endpoint);assert.equal(r.status,200,endpoint);return (await r.json()).data}
  const list=await json('/api/products?search='+encodeURIComponent(proof.name))
  const card=list.find(p=>p.id===proof.id),detail=await json('/api/products/'+encodeURIComponent(proof.id))
  for(const record of [card,detail]){
    assert(record);for(const key of ['id','name','unit','bundleSize','moq','basePrice'])assert.equal(record[key],proof[key],key)
    assert.equal(record.thumbnailUrl,proof.assets.photo.url);assert.equal(record.images[0].imageUrl,proof.assets.photo.url)
  }
  assert.equal(detail.videos[0].videoUrl,proof.assets.clip.url)
  // Verify what a recipient actually receives without running the SPA.
  const share=await fetch(origin+'/?page=product-detail&productId='+encodeURIComponent(proof.id),{headers:{'User-Agent':'Twitterbot/1.0'}})
  assert.equal(share.status,200);const html=await share.text()
  const minimum='Minimum order: '+proof.moq+' bundle ('+proof.bundleSize+' '+proof.unit+')'
  assert(html.match(/<meta property="og:description" content="([^"]*)"/)?.[1].startsWith(minimum))
  assert(html.match(/<meta name="description" content="([^"]*)"/)?.[1].startsWith(minimum))
  const noScript=html.match(/<noscript>(.*?)<\/noscript>/s)?.[1].replace(/<[^>]*>/g,'')
  assert(noScript?.includes(minimum));assert(noScript.includes('৳149.00 before delivery'))
  for(const [key,asset] of Object.entries(proof.assets)){
    const url=new URL(asset.url,origin);assert.equal(url.origin,origin)
    const r=await fetch(url,{redirect:'error'});assert.equal(r.status,200,asset.url);assert.equal(r.headers.get('content-type'),mime[key]);const bytes=Buffer.from(await r.arrayBuffer())
    assert.equal(bytes.length,asset.size);assert.equal(digest(bytes),asset.digest)
    if(key==='clip'){const partial=await fetch(url,{headers:{Range:'bytes=0-15'},redirect:'error'});assert.equal(partial.status,206);assert.equal(partial.headers.get('content-range'),'bytes 0-15/'+asset.size);assert.deepEqual(Buffer.from(await partial.arrayBuffer()),bytes.subarray(0,16))}
  }
  console.log('PASS exact approved buyer catalog card and detail terms; both uploaded public media URLs returned original file bytes, clip seek served correct range')
}
