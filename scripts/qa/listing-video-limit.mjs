// Invoked only by the isolated, local catalog-media recovery fixture.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function verifyListingVideoLimit({origin,seller,categoryId}) {
  const base=new URL(origin)
  assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1'&&base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))
  const call=async (endpoint,method='GET',body,headers={})=>{
    const r=await fetch(base.origin+'/api/supplier/products'+endpoint,{method,headers:{Authorization:'Bearer '+seller,'Content-Type':'application/json',...headers},body:body&&JSON.stringify(body)})
    return {status:r.status,body:await r.json()}
  }
  const suffix=randomUUID(),clips=Array.from({length:6},(_,i)=>({url:'https://fixture.invalid/'+suffix+'/'+i+'.webm',sortOrder:i})),
    form={name:'Supplier media limits '+suffix,description:'Synthetic clip-count fixture',categoryId,moq:2,stockQuantity:10,basePrice:7,unit:'pcs',images:[],priceTiers:[]}
  const rejected=await call('','POST',{...form,videos:clips});assert.equal(rejected.status,400);assert.equal(rejected.body.code,'PRODUCT_VIDEO_LIMIT')
  const valid=await call('','POST',{...form,videos:clips.slice(0,4)});assert.equal(valid.status,201);const id='/'+valid.body.data.id
  const version=valid.body.data.updatedAt
  const submit=clip=>call(id+'/videos','POST',{videoUrl:clip.url,sortOrder:4})
  const attempts=await Promise.all([submit(clips[4]),submit(clips[5])])
  assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);assert.equal(attempts.find(r=>r.status===409).body.code,'PRODUCT_VIDEO_LIMIT')
  const actual=await call(id);assert.equal(actual.status,200);assert.equal(actual.body.data.videos.length,5);assert.notEqual(actual.body.data.updatedAt,version)
  const snapshot=actual.body.data.videos.map(v=>[v.id,v.videoUrl,v.sortOrder])
  const outdated=await call(id,'PATCH',{...form,videos:clips.slice(0,4),expectedUpdatedAt:version})
  assert.equal(outdated.status,409);assert.equal(outdated.body.code,'PRODUCT_EDIT_STALE')
  const over=await call(id,'PATCH',{...form,videos:clips,expectedUpdatedAt:actual.body.data.updatedAt})
  assert.equal(over.status,409);assert.equal(over.body.code,'PRODUCT_VIDEO_LIMIT')
  const after=await call(id);assert.equal(after.body.data.updatedAt,actual.body.data.updatedAt);assert.deepEqual(after.body.data.videos.map(v=>[v.id,v.videoUrl,v.sortOrder]),snapshot)
  console.log('PASS listing media limit: new list, final-slot competition, stale full edit, unchanged five stored video identities after denied sixth')
}
