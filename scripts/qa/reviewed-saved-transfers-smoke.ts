// Uses a new locally created synthetic saved register. Exercises the real cart/receipt endpoints with no checkout.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
const out=execFileSync('bun',['scripts/qa/buyer-saved-register-smoke.ts'],{encoding:'utf8',env:process.env}),dir=out.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1];if(!dir)throw Error('Synthetic fixture missing')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite';const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8'))
const [{db},{NextRequest},wish,bulk,register,settings,legacy,save,restore,cart]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/app/api/wishlist/route'),import('../../src/app/api/cart/bulk/route'),import('../../src/app/api/buyer/saved-register/route'),import('../../src/app/api/buyer/saved-register/category-notifications/route'),import('../../src/app/api/categories/[id]/favorite/route'),import('../../src/app/api/cart/[itemId]/save-for-later/route'),import('../../src/app/api/save-for-later/[itemId]/move-to-cart/route'),import('../../src/app/api/cart/route')])
const serve=process.argv.includes('--serve'),server=Bun.serve({hostname:'127.0.0.1',port:serve?3395:0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname
 if(p==='/api/cart'&&req.method==='GET')return cart.GET(r);if(p==='/api/wishlist')return wish.GET(r);if(p==='/api/cart/bulk')return bulk.POST(r)
 if(p==='/api/buyer/saved-register')return register.GET(r);if(p==='/api/buyer/saved-register/category-notifications')return req.method==='POST'?settings.POST(r):settings.GET(r)
 const cat=p.match(/^\/api\/categories\/([^/]+)\/favorite$/);if(cat)return legacy.POST(r,{params:Promise.resolve({id:cat[1]})})
 const move=p.match(/^\/api\/(cart|save-for-later)\/([^/]+)\/(save-for-later|move-to-cart)$/)
 if(move){const m=move[1]==='cart'?save:restore,c={params:Promise.resolve({itemId:move[2]})};return req.method==='GET'?m.GET(r,c):m.POST(r,c)}return new Response(null,{status:404})}})
try{
 async function call(path:string,body?:any,extra:Record<string,string>={},who='owner'){const r=await fetch(new URL(path,server.url),{method:body===undefined?'GET':'POST',headers:{...(who?{Authorization:'Bearer '+actors[who]}:{}),'Content-Type':'application/json',...extra},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {s:r.status,j:await r.json()}}
 const reads=await Promise.all(Array.from({length:5},()=>call('/api/cart')));assert(reads.every(r=>r.s===200&&r.j.data.cartId===null&&r.j.data.totalAmountComplete&&r.j.data.suppliers.length===0));assert.equal(await db.carts.count(),0)
 const f='/api/buyer/saved-register/category-notifications',sel='/api/buyer/saved-register?kind=categories&itemId=follow-woven',k=(s:string)=>({'Idempotency-Key':s})
 const initial=(await call(sel)).j.data.row;assert.equal(initial.notifyRevision,0);assert.equal(initial.notifyOnNew,false)
 const choice={ownerId:'owner',itemId:'follow-woven',categoryId:'woven',expectedEnabled:false,value:true,revision:0},key='enable-owner-follow-only',original=await call(f,choice,k(key));assert.equal(original.s,201);assert.equal(original.j.data.notificationSent,false);assert.equal(original.j.data.newRevision,1)
 assert.equal((await call('/api/categories/woven/favorite',{notifyOnNew:false})).s,428)
 assert.equal((await call(f,{...choice,expectedEnabled:true,value:false,revision:1},k('disable-owner-follow-only'))).s,201)
 assert.equal((await call(f,choice,k('stale-restarted-choice'))).s,409);assert.equal((await call(f+'?itemId=follow-woven',undefined,k(key))).j.data.newRevision,1)
 assert.equal((await call(f+'?itemId=follow-woven',undefined,k(key),'other')).s,404)
 const pr=(await call('/api/wishlist?buyingOptions=1&itemId=wish-blue')).j.data[0].product,ind=pr.buyingOptions.find((x:any)=>x.id==='indigo'),navy=pr.buyingOptions.find((x:any)=>x.id==='navy')
 const first={wishlistItemId:'wish-blue',productId:'blue',variantId:'indigo',quantity:1.5,expectedItem:ind.reviewedItem,expectedCurrency:'BDT',expectedUnitPrice:74.55}
 const stale={...first,wishlistItemId:'other-blue',variantId:'navy',expectedItem:navy.reviewedItem,expectedUnitPrice:87}
 const plain=(await call('/api/wishlist?buyingOptions=1&itemId=wish-plain')).j.data[0].product
 const removed={wishlistItemId:'wish-plain',productId:'plain',variantId:null,quantity:1.5,expectedItem:plain.reviewedItem,expectedCurrency:'BDT',expectedUnitPrice:70.15}
 await db.wishlists.delete({where:{id:'wish-plain'}});await db.wishlists.create({data:{id:'new-plain-save',buyerId:'owner',productId:'plain'}})
 const body={items:[first,stale,removed]},fk=k('bulk-reviewed-owner-original'),missing=await call('/api/cart/bulk',{...body,recoverOnly:true},fk);assert.equal(missing.s,409);assert.equal(await db.cartItems.count(),0)
 const response=await call('/api/cart/bulk',body,fk);assert.equal(response.s,200,JSON.stringify(response.j).slice(0,250));assert.deepEqual(response.j.results.map((r:any)=>[r.wishlistItemId,r.status]),[['wish-blue','added'],['other-blue','rejected'],['wish-plain','rejected']]);assert.equal(response.j.results[2].details.field,'savedSelection');assert.equal(await db.cartItems.count(),1)
 const line=response.j.results[0].cartItemId;assert.equal((await db.cartItems.findUniqueOrThrow({where:{id:line}})).quantity,1.5)
 await db.wishlists.delete({where:{id:'wish-blue'}})
 const recall=await call('/api/cart/bulk',{...body,recoverOnly:true},fk);assert.deepEqual(recall.j.results,response.j.results);assert.equal(recall.j.data,null);assert.equal((await db.cartItems.findUniqueOrThrow({where:{id:line}})).quantity,1.5)
 const reverse='/api/cart/'+line+'/save-for-later',preview=await call(reverse,{action:'preview'});assert.equal(preview.j.data.resultingSavedQuantity,3);const saveKey=preview.j.data.reviewKey,rh=(s:string)=>({'X-Reviewed-Transfer':s})
 assert.equal((await call(reverse,undefined,rh(saveKey))).s,404);const saved=await call(reverse,{action:'confirm',reviewKey:saveKey});assert.equal(saved.j.data.savedItemId,'save-indigo')
 assert.equal((await call(reverse,undefined,rh(saveKey),'other')).s,404);assert.deepEqual((await call(reverse,undefined,rh(saveKey))).j.data,saved.j.data)
 const forward='/api/save-for-later/save-indigo/move-to-cart',rr=(await call(forward,{action:'preview',quantity:1.5})).j.data;assert.equal(rr.ready,true);assert.equal(rr.cartLineGoods,111.83)
 const moved=await call(forward,{action:'confirm',quantity:1.5,reviewKey:rr.reviewKey});assert.equal(moved.j.data.addedQuantity,1.5)
 const stable=async()=>JSON.stringify([await db.cartItems.findMany(),await db.savedForLater.findMany(),await db.orders.findMany(),await db.wallets.count(),await db.payments.count(),await db.auditLogs.count()])
 const after=await stable();assert.deepEqual((await call(forward,undefined,rh(rr.reviewKey))).j.data,moved.j.data);assert.equal((await call(forward,undefined,rh('a'.repeat(64)))).s,409);assert.equal((await call(forward,undefined,rh(rr.reviewKey),'other')).s,404);assert.equal(await stable(),after)
 assert.equal(await db.orders.count(),1);assert.equal(await db.payments.count(),0);console.log('PASS buyer-selected exact bulk worksheet: one 1.5 × 12-piece option added, another owner and stale re-save rejected individually, original read after source removed, no duplicate. Both transfer originals read without writes. Follow off→on→off revision 2 rejects ABA, original preserved, no delivery.');console.log('Disposable fixture:',dir)
 if(serve)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
