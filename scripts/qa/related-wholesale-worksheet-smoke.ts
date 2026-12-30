// Real bounded catalog/worksheet with generated local shoppers only.
// Run with Bun, ZYLOD_QA_DISPOSABLE_DB=1, disposable DB and loopback handlers.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep,resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import {PrismaClient} from '@prisma/client'
const api=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||api.protocol!=='http:'||!['127.0.0.1','localhost'].includes(api.hostname)||api.pathname!=='/'||api.username||api.password||api.search||api.hash)throw Error('New disposable database and loopback required')
const db=new PrismaClient(), baseline=process.env.QA_RELATED_BASELINE==='1'
const register=async(role:string)=>{const r=await fetch(api.origin+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userType:role,authProvider:'email',email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),businessName:'Local warehouse'})});assert.equal(r.status,201);return r.json()}
try {
 assert.equal(await db.products.count(),0);assert.equal(await db.users.count(),0)
 const seller=await register('supplier'), sp=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}}), cat=await db.categories.create({data:{name:'Fixture',slug:randomUUID()}})
 const listing=(name:string,extra:any={})=>db.products.create({data:{name,slug:randomUUID(),sku:'SKU-'+name,description:'Local fixture listing',categoryId:cat.id,supplierId:sp.id,unit:'kg',moq:0.25,stockQuantity:50,basePrice:10,isApproved:true,...extra}})
 const pack=await listing('Recorded bundle',{unit:'pcs',bundleSize:12,moq:1.5,priceTiers:{create:{minQty:1.5,maxQty:2,pricePerUnit:8}}})
 const anchor=await listing('Measured anchor',{priceTiers:{create:{minQty:0.25,maxQty:0.75,pricePerUnit:8}}})
 const option=await listing('Two actual options',{unit:'box',moq:2,variants:{create:[{variantName:'Colour',variantValue:'Blue',sku:'BLUE',stockQuantity:3,priceOverride:12.5},{variantName:'Colour',variantValue:'Red',sku:'RED',stockQuantity:1,priceOverride:1}]},stockQuantity:4})
 const blocked=await listing('Unconfirmed pack',{bundleSize:0.5})
 const foreign=await listing('Foreign denomination',{currency:'USD'})
 const anchorPath='/api/products/'+anchor.id, lookup=anchorPath+'/frequently-bought?limit=4'
 const response=await fetch(api.origin+lookup), data=(await response.json()).data;assert.equal(response.status,200);assert.equal(data.related.length,4)
 if(baseline){assert.equal(data.related.find((p:any)=>p.id===pack.id).purchaseTerms,undefined)}
 else {
  assert.equal(data.anchor.moq,0.25);assert.equal(data.anchor.purchaseTerms.min,8);assert.equal(data.anchor.purchaseTerms.goods,2)
  const by=(id:string)=>data.related.find((p:any)=>p.id===id)
  assert.equal(by(pack.id).moq,1.5);assert.equal(by(pack.id).bundleSize,12);assert.equal(by(pack.id).purchaseTerms.goods,12)
  assert.equal(by(option.id).purchaseTerms.min,12.5);assert.equal(by(option.id).purchaseTerms.max,12.5);assert.equal(by(option.id).requiresVariant,true)
  assert.equal(by(blocked.id).purchaseTerms.available,false);assert.equal(by(foreign.id).purchaseTerms.available,false)
  console.log('PASS actual related lookup: fractional MOQ, finite tier, complete pack, only MOQ-capable option, unsupported denomination/basis unquoted.')
 }
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {FrequentlyBoughtTogetherPage} from '@/components/pages/frequently-bought-together-page';import {RelatedProductsRail} from '@/components/shared/related-products-rail';createRoot(document.getElementById('app')).render(location.pathname==='/rail'?createElement(RelatedProductsRail,{productId:${JSON.stringify(anchor.id)}}):createElement(FrequentlyBoughtTogetherPage,{pageParams:{productId:${JSON.stringify(anchor.id)}}}));`
 const js=await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
   const u=new URL(req.url)
   if(u.pathname==='/page.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
   if(u.pathname==='/page.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
   if([anchorPath,anchorPath+'/frequently-bought','/api/cart','/api/cart/bulk'].includes(u.pathname))return fetch(api.origin+u.pathname+u.search,{method:req.method,headers:req.headers,...(req.method==='GET'?{}:{body:await req.text()})})
   if(u.pathname.startsWith('/api/'))return Response.json({error:'Unrelated service unavailable in isolated test'},{status:503})
   return new Response('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/page.css"></head><body><div id="app"></div><script src="/page.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try {
  for(const width of baseline?[360]:[360,1280]){
   const buyer=await register('buyer'),ctx=await browser.newContext({viewport:{width,height:830}})
   await ctx.addCookies([{name:'auth-token',value:buyer.token,url:site.url.origin}])
   await ctx.addInitScript((id:string)=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{user:{id,userType:'buyer'},isAuthenticated:true,token:null},version:0})),buyer.user.id)
   const page=await ctx.newPage();await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
   await page.goto(site.url.href)
   const cart=()=>db.cartItems.findMany({where:{cart:{buyerId:buyer.user.id}}})
   if(baseline){
    const submit=page.getByRole('button',{name:/Add \d+ Items? to Cart/i});await submit.waitFor()
    const posted=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/cart')&&r.request().postDataJSON().productId===anchor.id)
    await submit.click();await posted
    assert.equal((await cart()).find(x=>x.productId===anchor.id)?.quantity,1)
    console.log('PASS baseline: visible worksheet actually placed 1 kg in the cart despite a 0.25 kg minimum.')
   }else{
    await page.getByRole('heading',{name:'Related wholesale products'}).waitFor()
    const pick=(name:string)=>page.locator('li').filter({has:page.getByText(name,{exact:true})}).getByRole('button',{name:'Add',exact:true})
    for(const name of ['Measured anchor','Recorded bundle','Two actual options']){await pick(name).focus();await page.keyboard.press('Enter')}
    assert(await pick('Unconfirmed pack').isDisabled());assert(await pick('Foreign denomination').isDisabled())
    const measured=page.getByLabel('Quantity in kg for Measured anchor'), bundled=page.getByLabel('Quantity in bundle (12 pcs) for Recorded bundle')
    assert.equal(await measured.inputValue(),'0.25');assert.equal(await bundled.inputValue(),'1.5')
    const choice=page.getByLabel('Variant for Two actual options')
    assert.equal(await choice.inputValue(),'');const submit=page.getByRole('button',{name:'Add 3 lines to cart'})
    assert(await submit.isDisabled())
    const blue=await db.productVariants.findFirstOrThrow({where:{productId:option.id,variantValue:'Blue'}})
    await choice.selectOption(blue.id);assert(await submit.isEnabled())
    const posts:any[]=[]
    page.on('request',(r:any)=>{if(r.url().endsWith('/api/cart/bulk')&&r.method()==='POST')posts.push(r.postDataJSON())})
    if(width===360){
      await page.route('**/api/cart/bulk',async r=>{const actual=await r.fetch();assert.equal(actual.status(),200);await r.fulfill({status:503,contentType:'application/json',body:'{}'})})
      await submit.click();await page.getByText('The original cart action was not confirmed. Check its receipt before adding more goods.').waitFor()
      const once=await cart();assert.equal(once.length,3)
      await page.unroute('**/api/cart/bulk')
      await db.products.update({where:{id:anchor.id},data:{isActive:false}})
      await page.reload();await page.getByText('The source listing is no longer available. An earlier cart receipt can still be checked.').waitFor()
      const lookupButton=page.getByRole('button',{name:/Check original.*receipt/i});await lookupButton.waitFor()
      await lookupButton.focus();await page.keyboard.press('Enter')
      await page.getByText('Original catalog receipt recovered. Nothing was added again. Open the cart for its current balance.').waitFor()
      assert.equal(posts.length,2);assert.equal(posts[1].recoverOnly,true)
      await db.products.update({where:{id:anchor.id},data:{isActive:true}})
      const after=await cart();assert.deepEqual(after.map(x=>[x.id,x.quantity]),once.map(x=>[x.id,x.quantity]))
      assert.equal(after.find(x=>x.productId===anchor.id)?.quantity,0.25);assert.equal(after.find(x=>x.productId===pack.id)?.quantity,1.5)
      assert.equal(after.find(x=>x.productId===option.id)?.variantId,blue.id)
      const packed=posts[0].items.find((x:any)=>x.productId===pack.id);assert.equal(packed.expectedItem.bundleSize,12);assert.equal(packed.expectedUnitPrice,8)
      console.log('PASS 360px keyboard worksheet: 0.25 kg, 1.5 twelve-piece bundles, explicit blue option; committed lost response recovered without a second addition.')
    }else{
      await db.products.update({where:{id:pack.id},data:{bundleSize:24}})
      const answered=page.waitForResponse(r=>r.url().endsWith('/api/cart/bulk')&&r.request().method()==='POST');await submit.click();const batch=await (await answered).json()
      const rejected=batch.results.find((x:any)=>x.productId===pack.id);assert.equal(rejected.status,'rejected');assert.equal(rejected.details.code,'cart_review_changed')
      const lines=await cart();assert.equal(lines.length,2);assert(!lines.some(x=>x.productId===pack.id));assert.equal(lines.find(x=>x.productId===anchor.id)?.quantity,0.25)
      console.log('PASS 1280px actual reviewed request: a changed twelve-piece pack stayed out of the cart; the unchanged weighed item and selected SKU were added once.')
    }
    assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
    await page.goto(site.url.origin+'/rail')
    const card=page.getByRole('link',{name:'Recorded bundle',exact:true});await card.waitFor()
    assert((await card.innerText()).includes('8.00'));assert((await card.innerText()).includes('1.5'))
    for(const unavailable of ['Unconfirmed pack','Foreign denomination'])assert((await page.getByRole('link',{name:unavailable,exact:true}).innerText()).includes('Minimum unavailable'))
    assert((await page.getByRole('link',{name:'Two actual options',exact:true}).innerText()).includes('12.50'))
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    console.log('PASS '+width+'px actual PDP rail: eligible MOQ tier and option quote, unavailable basis/denomination not presented as prices.')

   }
   await ctx.close()
  }
 }finally{await browser.close();site.stop(true)}
}finally{await db.$disconnect()}
