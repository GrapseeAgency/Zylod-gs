import assert from 'node:assert/strict'
import {readFileSync,realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),fixture=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file?.startsWith('/tmp/zylod-storefront-terms-')||realpathSync(file)!==file||!/^\/tmp\/zylod-storefront-browser-[A-Za-z0-9]+\/fixture.json$/.test(fixture||''))throw Error('Dedicated disposable storefront fixture required')
const f=JSON.parse(readFileSync(fixture,'utf8')),{db}=await import('../../src/lib/db.ts'),{NextRequest}=await import('next/server')
const {PUT}=await import('../../src/app/api/suppliers/storefront/route.ts'),{PATCH}=await import('../../src/app/api/supplier/storefront/route.ts')
const seller=f.sellers[1],where={supplierId:seller.id}
async function write(m,body){return (m==='PUT'?PUT:PATCH)(new NextRequest('http://127.0.0.1/qa',{method:m,headers:{Cookie:'auth-token='+seller.token,'Content-Type':'application/json'},body:JSON.stringify(body)}))}
async function raw(){return (await db.sellerStoreCustomizations.findUniqueOrThrow({where})).customSections}
try{
 const initial=await db.sellerStoreCustomizations.findUnique({where});assert(!initial,'Dedicated empty secondary store expected')
 const keys=['aboutBio','banners','legacyFixtures'];const results=await Promise.all(keys.map((key,i)=>write(i===1?'PUT':'PATCH',{customSections:{[key]:key==='banners'?[{title:'Jute rolls'}]:i===0?'Our synthetic mill':{retained:true}},expectedCustomSections:{[key]:null}})))
 assert(results.every(r=>r.status===200),results.map(r=>r.status));const joined=JSON.parse(await raw());assert.deepEqual(joined,{...joined,aboutBio:'Our synthetic mill',banners:[{title:'Jute rolls'}],legacyFixtures:{retained:true}})
 const conflict=await Promise.all(['A','B'].map((v,i)=>write(i?'PATCH':'PUT',{customSections:{aboutBio:v},expectedCustomSections:{aboutBio:'Our synthetic mill'}})))
 assert.deepEqual(conflict.map(r=>r.status).sort(),[200,409]);assert.deepEqual(JSON.parse(await raw()).banners,joined.banners)
 await db.sellerStoreCustomizations.update({where,data:{customSections:'legacy-format-not-json'}})
 assert.equal((await write('PATCH',{customSections:{banners:[]}})).status,409)
 assert.equal(await raw(),'legacy-format-not-json')
 assert.equal((await write('PUT',{theme:'default'})).status,200);assert.equal(await raw(),'legacy-format-not-json')
 assert.equal((await write('PATCH',{customSections:'not valid json'})).status,400)
 assert.equal((await write('PATCH',{customSections:{aboutBio:'unreviewed'},expectedCustomSections:{banners:[]}})).status,400)
 assert.equal(await raw(),'legacy-format-not-json');assert.equal(await db.orders.count(),0)
 console.log('PASS independent simultaneous first writes, unknown fields retained, same-field race 200/409, unreadable legacy remains exact, unrelated theme still editable')
 // This helper created the secondary store customization; restore its original absent state.
 await db.sellerStoreCustomizations.delete({where})
}finally{await db.$disconnect()}
