// Disposable two-owner register and immutable original; no cart or order writer invoked.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-saved-register-');process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},register,remove,follow,legacy]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/buyer/saved-register/route'),import('../../src/app/api/buyer/saved-register/remove/route'),import('../../src/app/api/buyer/favorite-suppliers/window/route'),import('../../src/app/api/favorites/route')])
const serve=process.argv.includes('--serve'),server=Bun.serve({hostname:'127.0.0.1',port:serve?3392:0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname;if(p==='/api/buyer/saved-register'&&req.method==='GET')return register.GET(r);if(p==='/api/buyer/saved-register/remove')return req.method==='POST'?remove.POST(r):remove.GET(r);if(p==='/api/favorites')return legacy.GET(r);if(p==='/api/buyer/favorite-suppliers/window')return follow.GET(r);return new Response(null,{status:404})}})
try{
 const tokens:Record<string,string>={};for(const id of ['owner','other','merchant']){await db.users.create({data:{id,userType:id==='merchant'?'supplier':'buyer',authProvider:'email'}});tokens[id]=await createSession(id)}
 const supplier=await db.supplierProfiles.create({data:{userId:'merchant',companyName:'সুতা আড়ত',nidNumber:'synthetic',nidFrontImageUrl:'synthetic',nidBackImageUrl:'synthetic',tradeLicenseNumber:'synthetic',tradeLicenseImageUrl:'synthetic',tinNumber:'synthetic',bankAccountName:'synthetic',bankAccountNumber:'synthetic',bankName:'synthetic',branch:'synthetic'}})
 const cat=await db.categories.create({data:{id:'woven',name:'তাঁত',slug:'woven'}}),hidden=await db.categories.create({data:{id:'closed',name:'Unpublished category name',slug:'closed',isActive:false}})
 await db.followedCategories.createMany({data:[{id:'follow-woven',buyerId:'owner',categoryId:cat.id},{id:'follow-closed',buyerId:'owner',categoryId:hidden.id},{id:'other-category',buyerId:'other',categoryId:cat.id}]})
 const clock=new Date('2026-06-14T08:12:00.000Z')
 const goods=(id:string)=>({id,supplierId:supplier.id,categoryId:cat.id,name:'Fixture '+id,sku:'SKU-'+id,slug:'lot-'+id,description:'Disposable only',basePrice:99.5,unit:'pcs',bundleSize:12,moq:1.5,stockQuantity:100,isActive:id!=='retired',isApproved:id!=='draft',currency:id==='foreign'?'USD':'BDT'})
 const ids=['blue','foreign','retired','draft','split','withdrawn-option','plain',...Array.from({length:55},(_,i)=>'deep-'+String(i).padStart(2,'0'))]
 await db.products.createMany({data:ids.map(goods)})
 await db.productVariants.createMany({data:[['blue','indigo',100,74.55],['blue','navy',100,87],['split','split-A',1,40],['split','split-B',1,45]].map(([productId,id,stockQuantity,priceOverride])=>({id:String(id),productId:String(productId),variantName:'Colour',variantValue:String(id),sku:'OPTION-'+id,stockQuantity:Number(stockQuantity),priceOverride:Number(priceOverride)}))})
 await db.productPriceTiers.create({data:{productId:'plain',minQty:1.5,maxQty:2,pricePerUnit:70.15}})
 await db.wishlists.createMany({data:[...ids.map(productId=>({id:'wish-'+productId,buyerId:'owner',productId,note:'private '+productId,createdAt:clock})),{id:'other-blue',buyerId:'other',productId:'blue',note:'other private',createdAt:clock}]})
 await db.savedForLater.createMany({data:[{id:'save-indigo',userId:'owner',productId:'blue',variantId:'indigo',quantity:1.5},{id:'save-missing',userId:'owner',productId:'withdrawn-option',variantId:'old-option',quantity:2},{id:'save-usd',userId:'owner',productId:'foreign',quantity:5},{id:'save-plain',userId:'owner',productId:'plain',quantity:1.5},{id:'other-plain',userId:'other',productId:'plain',quantity:1.5}]})
 const order=await db.orders.create({data:{buyerId:'owner',orderNumber:'HIST-PURCHASE',totalAmount:11,subOrders:{create:{supplierId:supplier.id,subtotal:11}}}})
 const before=async()=>JSON.stringify([await db.orders.findMany(),await db.subOrders.findMany(),await db.cartItems.findMany(),await db.products.findMany({orderBy:{id:'asc'}}),await db.payments.count(),await db.wallets.count()]);const initial=await before()
 const api='/api/buyer/saved-register',call=async(path:string,who='owner',key?:string,body?:unknown)=>{const r=await fetch(new URL(path,server.url),{method:body?'POST':'GET',headers:{...(who?{Authorization:'Bearer '+tokens[who]}:{}),...(key?{'Idempotency-Key':key}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {s:r.status,j:await r.json()}}
 const read=(k:string,params:string,who='owner')=>call(api+'?kind='+k+params,who),item=(k:string,id:string,who='owner')=>read(k,'&itemId='+id,who)
 assert.equal((await read('wishlist','', '')).s,401);assert.equal((await item('products','other-blue')).s,404);assert.equal((await item('wishlist',order.id)).s,404)
 const first=(await read('products','&limit=7')).j.data;assert.equal(first.totalMatching,62);assert.equal(first.rows.length,7);assert.equal(first.kind,'products');assert(first.next);assert.equal(first.rows.some((r:any)=>'note' in r),false)
 const compatibility=(await call('/api/favorites')).j;assert.equal(compatibility.meta.totalMatching,62);assert.equal(compatibility.data.length,50);assert.equal((await call('/api/favorites?after='+compatibility.meta.next)).j.data.length,12)
 const membership=await call('/api/favorites?mode=membership&productId=blue&productId=deep-00&productId=unsaved');assert.deepEqual(membership.j.data.productIds.sort(),['blue','deep-00']);assert.equal((await call('/api/favorites?mode=membership&productId=deep-00','other')).j.data.productIds.length,0)
 const boundary=first.rows.at(-1);await db.wishlists.delete({where:{id:boundary.id}})
 const seen=new Set(first.rows.map((r:any)=>r.id));let next=first.next
 while(next){const page=(await read('products','&limit=7&after='+next)).j.data;assert.equal(page.totalMatching,61);for(const r of page.rows){assert(!seen.has(r.id));seen.add(r.id)}next=page.next}
 assert.equal(seen.size,62);assert.equal((await read('wishlist','&after='+first.next)).s,400);assert.equal((await read('products','&after='+first.next,'other')).s,400)
 for(const [id,state] of [['draft','not_approved'],['retired','retired']]){
  const r=(await item('wishlist','wish-'+id)).j.data.row;assert.equal(r.product.publication,state);assert.equal(r.product.name,null);assert.equal(r.product.minimumQuote,null);assert.equal(r.product.supplier,null)
 }
 assert.equal((await item('wishlist','wish-foreign')).j.data.row.product.quoteState,'not_a_bdt_listing')
 assert.equal((await item('wishlist','wish-split')).j.data.row.product.minimumQuote,null)
 const blue=(await item('products','wish-blue')).j.data.row;assert.equal(blue.source,'explicit_product_save');assert.equal(blue.selection,'listing_only');assert.equal(blue.storedVariantId,null);assert.equal(blue.product.minimumQuote.low,74.55);assert.equal(blue.product.minimumQuote.high,87);assert.equal(blue.product.minimumQuote.quantity,1.5);assert(blue.product.minimumQuote.unit.includes('12'))
 const later=(await item('later','save-indigo')).j.data.row;assert.equal(later.storedVariantId,'indigo');assert.equal(later.selectedVariantSku,'OPTION-indigo');assert.equal(later.savedQuote.goods,111.83);assert.equal(later.moveReviewAvailable,true)
 for(const r of ['save-missing','save-usd']){const v=(await item('later',r)).j.data.row;assert.equal(v.savedQuote,null);assert.equal(v.moveReviewAvailable,false)}
 const cats=(await read('categories','')).j.data;assert.equal(cats.totalMatching,2);assert.equal(cats.rows.find((r:any)=>r.id==='follow-closed').category.name,null);assert.equal((await call('/api/buyer/favorite-suppliers/window')).j.data.total,0)
 const k='private-wishlist-remove-original',which='wish-deep-00',review=(await item('wishlist',which)).j.data.row.removalReview,body={ownerId:'owner',kind:'wishlist',itemId:which,review}
 await db.wishlists.update({where:{id:which},data:{note:'edited'}})
 assert.equal((await call(api+'/remove','owner',k,body)).s,409);assert.equal((await item('wishlist',which)).s,200)
 body.review=(await item('wishlist',which)).j.data.row.removalReview
 assert.equal((await call(api+'/remove?kind=wishlist&itemId='+which,'owner',k)).s,404)
 const race=await Promise.all([call(api+'/remove','owner',k,body),call(api+'/remove','owner',k,body)]);assert.deepEqual(race.map(x=>x.s).sort(),[200,201]);assert.deepEqual(race[0].j.data,race[1].j.data)
 await db.wishlists.create({data:{id:'re-added-deep-00',buyerId:'owner',productId:'deep-00',note:'new selection'}})
 assert.equal((await item('wishlist',which)).s,404);assert.equal((await item('wishlist','re-added-deep-00')).s,200)
 const recalled=(await call(api+'/remove?kind=wishlist&itemId='+which,'owner',k));assert.equal(recalled.s,200);assert.equal(recalled.j.data.itemId,which);assert.equal(recalled.j.data.orderCreated,false);assert.equal((await call(api+'/remove?kind=wishlist&itemId='+which,'other',k)).s,404)
 assert.equal(await before(),initial);assert.equal(await db.auditLogs.count({where:{action:'buyer_saved_record_removed'}}),1)
 writeFileSync(dir+'/actors.json',JSON.stringify(tokens),{mode:0o600});console.log('PASS 62 real saves, 7-row keysets after a deleted tied anchor, account and source scope, retired/nonpublic hidden metadata, exact 12-pack/MOQ/option, foreign and split stock unquotable, 1.5 × 74.55 → ৳111.83. Explicit removal race and key-only original after a new save; unchanged carts/purchases/stock/payments.');console.log('Disposable fixture:',dir)
 if(serve)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
