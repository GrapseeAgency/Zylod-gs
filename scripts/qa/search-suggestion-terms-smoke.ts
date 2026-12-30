// Actual public suggestions and four web search surfaces. No external rates or live data.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
const api=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||api.protocol!=='http:'||!['127.0.0.1','localhost'].includes(api.hostname)||api.pathname!=='/'||api.username||api.password||api.search||api.hash)throw Error('New disposable SQLite and loopback required')
const db=new PrismaClient(),baseline=process.env.QA_SUGGEST_BASELINE==='1'
try {
 assert.equal(await db.products.count(),0)
 const supplier=await db.users.create({data:{authProvider:'email',userType:'supplier'}}), sp=await db.supplierProfiles.create({data:{userId:supplier.id,companyName:'Local mill',nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const category=await db.categories.create({data:{name:'Local warehouse category',slug:randomUUID()}})
 const add=(name:string,extra:any)=>db.products.create({data:{name,slug:randomUUID(),sku:'SKU-'+name,description:'Local synthetic fixture',supplierId:sp.id,categoryId:category.id,isApproved:true,moq:2,unit:'pcs',basePrice:71,stockQuantity:20,...extra}})
 await add('Mill bundle',{bundleSize:12,basePrice:100,priceTiers:{create:{minQty:2,maxQty:4,pricePerUnit:74.5}}})
 await add('Mill options',{moq:2,variants:{create:[{variantName:'Style',variantValue:'Fine',stockQuantity:3,priceOverride:7.75},{variantName:'Style',variantValue:'Coarse',stockQuantity:3,priceOverride:9.25},{variantName:'Style',variantValue:'Gone',stockQuantity:1,priceOverride:1}]}})
 await add('Mill split',{moq:2,variants:{create:[{variantName:'Type',variantValue:'A',stockQuantity:1,priceOverride:5},{variantName:'Type',variantValue:'B',stockQuantity:1,priceOverride:6}]}})
 await add('Mill foreign',{currency:'USD'});await add('Mill subpack',{bundleSize:0.5,unit:'kg'})
 await add('Other cloth',{unit:'kg',moq:0.25,basePrice:4.55})
 const get=async(q:string)=>(await (await fetch(api.origin+'/api/search/suggestions?q='+encodeURIComponent(q))).json()).data.products
 const rows=await get('Mill');assert.equal(rows.length,5)
 if(baseline)assert.equal(rows.find((r:any)=>r.name==='Mill bundle').basePrice,100)
 else {
  const by=(name:string)=>rows.find((x:any)=>x.name===name)
  assert.equal(by('Mill bundle').purchaseTerms.min,74.5);assert.equal(by('Mill bundle').purchaseTerms.goods,149);assert.equal(by('Mill bundle').bundleSize,12)
  assert.deepEqual([by('Mill options').purchaseTerms.min,by('Mill options').purchaseTerms.max],[7.75,9.25])
  for(const name of ['Mill split','Mill foreign','Mill subpack'])assert.equal(by(name).purchaseTerms.available,false)
  assert.equal((await get('Other cloth'))[0].moq,0.25)
  console.log('PASS live suggestion projection: real tier at MOQ, true eligible SKU range, subunit/foreign/insufficient option stock unavailable.')
 }
 const script=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {CategoryTabsAndProducts} from '@/components/home/category-tabs-products';import {HeroIntelligentSearch} from '@/components/home/hero-intelligent-search';import {MobileSearchBar} from '@/components/mobile/mobile-search-bar';import {SearchSuggestionsPage} from '@/components/pages/search-suggestions-page';createRoot(document.querySelector('#app')).render(createElement(location.pathname==='/hero'?HeroIntelligentSearch:location.pathname==='/desktop'?CategoryTabsAndProducts:location.pathname==='/mobile'?MobileSearchBar:SearchSuggestionsPage));`
 const js=await build({stdin:{contents:script,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){const u=new URL(req.url)
  if(u.pathname==='/page.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/page.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(u.pathname==='/api/search/suggestions'||(u.pathname==='/api/products'&&u.searchParams.has('search')))return fetch(api.origin+u.pathname+u.search)
  if(u.pathname.startsWith('/api/'))return Response.json({error:'Unrelated service disabled in test'},{status:503})
  return new Response('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/page.css"></head><body><div id="app"></div><script src="/page.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try {
  for(const [path,width] of (baseline?[['standalone',360]]:[['standalone',360],['mobile',320],['desktop',1280],['hero',360],['hero',1280]]) as [string,number][]) {
   const ctx=await browser.newContext({viewport:{width,height:860}}),page=await ctx.newPage()
   page.on('pageerror',(e:Error)=>console.error('Browser component error on '+path+': '+e.message.slice(0,300)))
   await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
   await page.goto(site.url.origin+'/'+path)
   const input=page.getByRole('textbox').first();await input.fill('Mill')
   const row=(name:string)=>page.getByRole('button').filter({has:page.getByText(name,{exact:true})})
   await row('Mill bundle').waitFor()
   if(baseline){
    assert((await row('Mill bundle').innerText()).includes('100'));assert((await row('Mill foreign').innerText()).includes('71'))
    console.log('PASS baseline styled buyer screen: shows nominal 100 instead of actual tier 74.50; foreign listing displays nominal BDT figure.')
   }else{
    const price=await row('Mill bundle').innerText();assert(price.includes('74.50')&&price.includes('12 pcs')&&price.includes('2'))
    const options=await row('Mill options').innerText();assert(options.includes('7.75')&&options.includes('9.25'))
    for(const unavailable of ['Mill split','Mill foreign','Mill subpack']){const text=await row(unavailable).innerText();assert(text.includes('View terms')&&!text.includes('৳'))}
    const layout=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(el=>[el.tagName,el.className?.toString().slice(0,90),Math.round(el.getBoundingClientRect().right)])}))
    assert(layout.width<=layout.viewport,JSON.stringify({path,...layout}))
    console.log('PASS '+path+' '+width+'px: exact MOQ/pack, eligible SKU range, no nominal price substituted on three unavailable results.')
    // Delay an actual, already-looked-up response, not fabricated search data.
    let unblock!:()=>void, reached!:()=>void
    const waitOld=new Promise<void>(resolve=>{reached=resolve}),releaseOld=new Promise<void>(resolve=>{unblock=resolve})
    await page.route(path==='hero'?'**/api/products?**':'**/api/search/suggestions?**',async r=>{
      if(new URL(r.request().url()).searchParams.get(path==='hero'?'search':'q')!=='Mill bundle')return r.continue()
      const original=await r.fetch();reached();await releaseOld;await r.fulfill({response:original}).catch(()=>{})
    })
    await input.fill('Mill bundle')
    await Promise.race([waitOld,new Promise((_,reject)=>setTimeout(()=>reject(Error('Older search not requested')),5000))])
    try{
      await input.fill('Other cloth');await row('Other cloth').waitFor()
      const latest=await row('Other cloth').innerText();assert(latest.includes('4.55')&&latest.includes('0.25'))
    }finally{unblock()}
    await page.waitForTimeout(250)
    assert.equal(await row('Mill bundle').count(),0);assert.equal(await row('Other cloth').count(),1)
    console.log('PASS '+path+': late older response does not replace the current 0.25 kg quote.')
   }
   await ctx.close()
  }
 }finally{await browser.close();site.stop(true)}
}finally{await db.$disconnect()}
