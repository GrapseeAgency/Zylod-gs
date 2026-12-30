import assert from 'node:assert/strict'
import {readFileSync,realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),fixture=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file?.startsWith('/tmp/zylod-storefront-terms-')||realpathSync(file)!==file||!/^\/tmp\/zylod-storefront-browser-[A-Za-z0-9]+\/fixture.json$/.test(fixture||''))throw Error('Disposable featured fixture required')
const f=JSON.parse(readFileSync(fixture,'utf8')),s=f.sellers[0],{db}=await import('../../src/lib/db.ts'),{NextRequest}=await import('next/server')
const {GET,PATCH}=await import('../../src/app/api/supplier/storefront/route.ts')
const {PUT}=await import('../../src/app/api/suppliers/storefront/route.ts')
const base='http://127.0.0.1/qa',headers={Cookie:'auth-token='+s.token,'Content-Type':'application/json'}
async function set(ids,expected,legacy=false){
 const body=legacy?{featuredProductIds:JSON.stringify(ids),expectedCustomSections:{featuredProductIds:expected}}:{customSections:{featuredProductIds:ids},expectedCustomSections:{featuredProductIds:expected}}
 const r=await (legacy?PATCH:PUT)(new NextRequest(base,{method:legacy?'PATCH':'PUT',headers,body:JSON.stringify(body)}));return r.status
}
async function read(owner){return (await (await GET(new NextRequest(base+(owner?'':'?supplierId='+s.id),owner?{headers}:{}))).json()).data}
try{
 const ids=Array.from({length:8},(_,i)=>'storefront-fixture-'+String(i+1).padStart(3,'0'))
 assert.equal(await set(ids,null,true),200);assert.deepEqual((await read(false)).featuredProducts.map(x=>x.id),ids)
 assert.equal(await set([...ids,'storefront-fixture-020'],ids),400);assert.equal(await set([ids[0],ids[0]],ids),400)
 assert.equal(await set(['storefront-fixture-031'],ids),409);assert.equal(await set(['storefront-fixture-032'],ids),409)
 assert.equal(await set([f.last,f.first],ids),200)
 assert.equal(await set([f.first],ids),409)
 const out=await read(false);assert.deepEqual(out.featuredProducts.map(x=>x.id),[f.last,f.first]);const p=out.featuredProducts[1];assert.equal(p.bundleSize,12);assert.equal(p.priceTiers[0].pricePerUnit,70.25)
 await db.products.update({where:{id:f.last},data:{isApproved:false}})
 assert.deepEqual((await read(false)).featuredProducts.map(x=>x.id),[f.first]);assert.deepEqual(JSON.parse((await read(true)).storeCustomization.customSections).featuredProductIds,[f.last,f.first])
 assert.equal(await set([], [f.last,f.first]),200);assert.equal((await read(false)).featuredProducts.length,0)
 assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 console.log('PASS ordered eight, ninth/duplicate refusals, pending/inactive refusal, stale edit 409, packed finite tier, withdrawn hidden for visitor, explicit clear, zero orders/payments')
}finally{await db.$disconnect()}
