import assert from 'node:assert/strict'
// Existing isolated catalog recovery fixture supplies an approved 12-piece pack at BDT 74.50.
export async function verifySavedCartTransfer(origin,buyer,productId,secondProductId){
  const b=new URL(origin);assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1'&&b.protocol==='http:'&&['127.0.0.1','localhost'].includes(b.hostname))
  const call=async(path,method='GET',body,status=200)=>{
    const r=await fetch(b.origin+path,{method,headers:{Authorization:'Bearer '+buyer,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
    assert.equal(r.status,status,path);return r.json()
  }
  const s=(await call('/api/save-for-later','POST',{productId,quantity:1.25})).data,base='/api/save-for-later/'+s.id
  const original=(await call(base)).data
  assert.equal(original.quantity,1.25);assert.equal(original.savedTerms.reason,'Saved quantity is below the current minimum')
  const move=base+'/move-to-cart'
  const incomplete=(await call(move,'POST',{action:'preview'})).data
  assert.equal(incomplete.ready,false);assert.equal(incomplete.reviewKey,null);assert.equal(incomplete.requestedQuantity,1.25)
  const view=(await call(move,'POST',{action:'preview',quantity:'২.০০'})).data
  assert(view.ready&&view.reviewKey);assert.equal(view.purchasingUnit,'bundle (12 pcs)');assert.equal(view.currentUnitPrice,74.5)
  const request={action:'confirm',quantity:2,reviewKey:view.reviewKey}
  const twins=await Promise.all([call(move,'POST',request),call(move,'POST',request)])
  assert.deepEqual(twins.map(x=>x.replayed).sort(),[false,true]);assert.deepEqual(twins[0].data,twins[1].data)
  assert.equal(twins[0].data.addedQuantity,2);assert.equal(twins[0].data.cartQuantity,view.previousCartQuantity+2)
  const again=await call(move,'POST',request);assert(again.replayed);assert.deepEqual(again.data,twins[0].data)
  await call(base,'GET',undefined,404)
  const reverse='/api/cart/'+twins[0].data.cartItemId+'/save-for-later'
  const back=(await call(reverse,'POST',{action:'preview'})).data
  assert(back.ready&&back.reviewKey);assert.equal(back.purchasingUnit,'bundle (12 pcs)');assert.equal(back.cartQuantity,twins[0].data.cartQuantity)
  assert.equal(back.previousSavedQuantity,0);assert.equal(back.resultingSavedQuantity,back.cartQuantity)
  const confirm={action:'confirm',reviewKey:back.reviewKey}
  const returned=await Promise.all([call(reverse,'POST',confirm),call(reverse,'POST',confirm)])
  assert.deepEqual(returned.map(x=>x.replayed).sort(),[false,true]);assert.deepEqual(returned[0].data,returned[1].data)
  const saved=(await call('/api/save-for-later/'+returned[0].data.savedItemId)).data
  assert.equal(saved.productId,productId);assert.equal(saved.quantity,back.cartQuantity);assert.equal(saved.variantId,null)
  const stillSaved=await call(reverse,'POST',confirm);assert(stillSaved.replayed);assert.equal(stillSaved.data.savedItemId,saved.id)
  if(secondProductId){
    const sibling=(await call('/api/save-for-later','POST',{productId:secondProductId,quantity:2})).data
    const first=await call('/api/save-for-later?limit=1')
    assert.equal(first.data.length,1);assert(first.meta.hasMore&&first.meta.nextCursor&&first.meta.nextBefore)
    const cursor=first.data[0].id;assert.equal(first.meta.nextCursor,cursor)
    await call('/api/save-for-later/'+cursor,'DELETE')
    const next=await call('/api/save-for-later?'+new URLSearchParams({limit:'1',cursor,before:first.meta.nextBefore}))
    assert.equal(next.data.length,1);assert.equal(next.data[0].id,cursor===sibling.id?saved.id:sibling.id);assert.equal(next.meta.hasMore,false)
    await call('/api/save-for-later?limit=20&cursor=only','GET',undefined,400)
    console.log('PASS saved shelf cursor resolves exact next item even after deleting its original boundary')
  }
  console.log('PASS cart to shelf preserves the exact pack, one durable receipt and one saved line')
  console.log('PASS saved exact pack/quantity, explicit revised quantity, concurrent move and durable identical receipt without double addition')
}
