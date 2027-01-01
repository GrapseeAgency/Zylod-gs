// Synthetic owners, catalog and placeholder history only. No live data, external voice or trend service.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
const seed=execFileSync('bun',['scripts/qa/buyer-saved-register-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1];if(!dir)throw Error('Missing fixture')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite';const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8'))
const [{db},{NextRequest},history,voice,popular,suggestions,view,review]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/app/api/search/history/route'),import('../../src/app/api/search/voice/route'),import('../../src/app/api/search/popular/route'),import('../../src/app/api/search/suggestions/route'),import('../../src/app/api/products/recently-viewed/route'),import('../../src/app/api/buyer/history-review/route')])
const serve=process.argv.includes('--serve'),server=Bun.serve({hostname:'127.0.0.1',port:serve?3400:0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname,m=req.method;if(p==='/api/search/history')return m==='POST'?history.POST(r):history.GET(r);if(p==='/api/search/voice')return voice.POST(r);if(p==='/api/search/popular')return m==='POST'?popular.POST(r):popular.GET(r);if(p==='/api/search/suggestions')return suggestions.GET(r);if(p==='/api/products/recently-viewed')return m==='POST'?view.POST(r):view.GET(r);if(p==='/api/buyer/history-review')return m==='POST'?review.POST(r):review.GET(r);return new Response(null,{status:404})}})
const call=async(path:string,who='owner',body?:unknown,key?:string)=>{const r=await fetch(new URL(path,server.url),{method:body?'POST':'GET',headers:{...(who?{Authorization:'Bearer '+actors[who]}:{}),...(key?{'Idempotency-Key':key}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {s:r.status,j:await r.json()}}
try{
 const account='/api/search/history',rv='/api/buyer/history-review',views='/api/products/recently-viewed',q='Fixture private purchase query',old='private-synthetic-transcript-for-fixture'
 await db.popularSearches.create({data:{id:'unclassified-source',query:old,searchCount:820,trendingScore:82}})
 const pub=async()=>JSON.stringify(await db.popularSearches.findMany()),initial=await pub()
 const finances=async()=>JSON.stringify([await db.orders.count(),await db.subOrders.count(),await db.cartItems.count(),await db.wallets.count(),await db.payments.count(),await db.products.findMany({select:{id:true,stockQuantity:true},orderBy:{id:'asc'}})]),before=await finances()
 assert.equal((await call(account,'')).s,401);assert.equal((await call(views,'')).s,401)
 const guest=await call('/api/search/voice','',{query:'guest private phrase'});assert.equal(guest.j.savedPrivately,false);assert.equal(await db.searchHistory.count(),0)
 const typed=(await call(account,'owner',{query:q,searchType:'text',filters:'{"sort":"price_asc"}'})).j.data;assert(typed.id)
 assert.equal((await call('/api/search/voice','owner',{query:q})).j.savedPrivately,true)
 await call(account,'other',{query:q,searchType:'text'})
 const day=new Date('2025-09-14T00:00:00.000Z');await db.searchHistory.createMany({data:Array.from({length:56},(_,i)=>({id:'archived-'+String(i).padStart(2,'0'),userId:'owner',query:'Saved private '+i,searchType:'text',createdAt:day}))})
 const first=(await call(account+'?limit=8')).j;assert.equal(first.meta.totalMatching,58);assert.equal(first.data.length,8);const cursor=first.meta.next;assert(cursor)
 await db.searchHistory.delete({where:{id:first.data.at(-1).id}});const next=(await call(account+'?limit=8&after='+cursor)).j;assert.equal(next.data.length,8);assert(!first.data.some((r:any)=>next.data.some((n:any)=>n.id===r.id)))
 assert.equal((await call(account+'?after='+cursor,'other')).s,400);assert.equal((await call(account+'?type=voice&after='+cursor)).s,400);assert.equal((await call(account+'?itemId='+typed.id,'other')).s,404)
 const voiceOnly=(await call(account+'?type=voice')).j;assert.equal(voiceOnly.data.length,1);assert.equal(voiceOnly.data[0].resultCountEvidence,'not_independently_verified')
 const cats=(await call('/api/search/popular','')).j;assert.equal(cats.trendStatus,'no_approved_public_source');assert.deepEqual(cats.discovery.items.map((x:any)=>x.id),['woven']);assert.equal(cats.data.length,0);assert(!JSON.stringify(cats).includes(old))
 const suggest=await call('/api/search/suggestions?q=private-synthetic-transcript','');assert.equal(suggest.s,200);assert(!JSON.stringify(suggest.j).includes(old));assert(suggest.j.data.fallbackSuggestions.length>0);assert.equal((await call('/api/search/popular','owner',{query:q})).s,503);assert.equal(await pub(),initial)
 await db.browsingHistory.createMany({data:['blue','plain','draft','retired','foreign'].map(productId=>({id:'view-'+productId,buyerId:'owner',productId,viewedAt:day}))});await db.browsingHistory.create({data:{id:'other-view',buyerId:'other',productId:'blue'}})
 const v=(await call(views+'?limit=2')).j;assert.equal(v.meta.totalMatching,3);assert.equal(v.data.length,2);await db.browsingHistory.delete({where:{id:v.data[1].id}});assert.equal((await call(views+'?limit=2&after='+v.meta.next)).j.data.length,1);assert.equal((await call(views+'?after='+v.meta.next,'other')).s,400);assert.equal((await call(views+'?itemId=view-draft')).s,404)
 const single=rv+'?kind=search&scope=one&itemId='+typed.id,original='private-original-typed-only',preview=(await call(single)).j.data
 const draft=(p:any)=>({ownerId:p.ownerId,kind:p.kind,scope:p.scope,itemId:p.itemId,reviewKey:p.reviewKey})
 assert.equal((await call(single,'owner',undefined,original)).s,404);assert.equal((await call(rv,'other',draft(preview),original)).s,409);const done=await call(rv,'owner',draft(preview),original);assert.equal(done.s,201);assert.equal(done.j.data.removedCount,1);assert.equal((await call(account+'?type=voice')).j.data[0].query,q);assert.equal((await call(single,'other',undefined,original)).s,404)
 await call(account,'owner',{query:q,searchType:'text'});assert.deepEqual((await call(single,'owner',undefined,original)).j.data,done.j.data);assert.equal((await call(account,'other')).j.data[0].query,q);assert.equal((await call(account)).j.meta.totalMatching,50)
 const all=rv+'?kind=viewed&scope=all',oldAll=(await call(all)).j.data;await call(views,'owner',{productId:'deep-01'});assert.equal((await call(rv,'owner',draft(oldAll),'stale-view-history-all')).s,409)
 const current=(await call(all)).j.data,clear=await call(rv,'owner',draft(current),'current-view-history-all');assert.equal(clear.s,201);assert.equal(clear.j.data.removedCount,current.recordCount);assert.equal(await db.browsingHistory.count({where:{buyerId:'other'}}),1)
 await call(views,'owner',{productId:'deep-02'});assert.deepEqual((await call(all,'owner',undefined,'current-view-history-all')).j.data,clear.j.data)
 const records=await db.auditLogs.findMany({where:{action:'private_history_selection_cleared'}});assert.equal(records.length,2);assert(!JSON.stringify(records).includes(q));assert(!JSON.stringify(records).includes(old));assert.equal(await finances(),before);assert.equal(await pub(),initial)
 console.log('PASS two signed-in histories and guest privacy, no private query publication, only published catalog discovery, 58 tied/stable rows, hidden views excluded, reviewed row/all replay and stale refusal, immutable text-free receipts, unchanged stock/commerce.')
 console.log('Disposable fixture:',dir);if(serve)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
