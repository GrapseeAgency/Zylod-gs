import assert from 'node:assert/strict'
import {realpathSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const api=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||api.protocol!=='http:'||!['localhost','127.0.0.1'].includes(api.hostname)||api.pathname!=='/'||api.username||api.password||api.search||api.hash||!file.startsWith(realpathSync(tmpdir())+sep)||realpathSync(file)!==file)throw Error('Disposable fresh loopback catalog required')
const db=new PrismaClient()
async function request(path:string,token?:string,body?:unknown){const r=await fetch(api.origin+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,...await r.json()}}
async function account(role:string){const r=await request('/api/auth/register',undefined,{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),userType:role,authProvider:'email',fullName:'Local Buyer',businessName:'Fixture supplier',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.status,201);return r}
try{
 assert.equal(await db.products.count(),0)
 const admin=await account('admin'),seller=await account('supplier'),buyer=await account('buyer'),cat=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}}),sup=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const item=await db.products.create({data:{name:'Cotton bolt bundles',sku:randomUUID(),slug:randomUUID(),description:'Local cotton',supplierId:sup.id,categoryId:cat.id,basePrice:15,unit:'bolt',moq:2,stockQuantity:20,isApproved:true,isActive:true}})
 const id=item.id,path='/api/products/'+id+'/qa'
 await db.productQas.createMany({data:Array.from({length:54},(_,i)=>({id:'q-'+i.toString().padStart(3,'0'),productId:id,userId:buyer.user.id,question:i===0?'Which original 100%_cotton batch?':'Is pack '+i+' labelled?',createdAt:new Date(2020,0,1),...(i===53?{answer:'Historical reply without an author record',answeredAt:new Date(2020,0,2)}:{})}))})
 assert.equal((await request(path,seller.token,{qaId:'q-052',answer:'A supplier recorded this lot.'})).status,200)
 assert.equal((await request(path,admin.token,{qaId:'q-051',answer:'Platform answer on bundle terms.'})).status,200)
 const r=await request(path+'?view=archive&limit=7&status=answered'),literal=await request(path+'?view=archive&search='+encodeURIComponent('100%_cOTTON'))
 assert.deepEqual([r.total,r.matching,r.counts.answered,r.counts.unanswered],[54,3,3,51]);assert.deepEqual(r.data.map((x:{answeredByRole:unknown})=>x.answeredByRole),[null,'supplier','admin'])
 assert.equal(literal.matching,1);assert.equal(literal.data[0].id,'q-000')
 const first=await request(path+'?view=archive&limit=2');assert.equal((await request(path+'?view=archive&status=answered&cursor='+encodeURIComponent(first.nextCursor))).status,400)
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {useNavigationStore as store} from '@/store/navigation-store';import {WebLocaleProvider} from '@/lib/web-locale';import {ProductQas} from '@/components/product/product-qas';import {ProductQaPage} from '@/components/pages/product-qa-page';import {ProductDetailPage} from '@/components/pages/product-detail-page';import {MobileProductDetailPage} from '@/components/mobile/mobile-product-detail-page';
 function App(){const page=store(s=>s.currentPage);return createElement(WebLocaleProvider,null,page==='product-detail'?createElement(innerWidth<768?MobileProductDetailPage:ProductDetailPage):page==='product-qa'?createElement(ProductQaPage):createElement(ProductQas,{productId:${JSON.stringify(id)}}))}createRoot(document.querySelector('#app')).render(createElement(App));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({port:0,hostname:'127.0.0.1',fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(req.method==='GET'&&[path,'/api/products/'+id].includes(u.pathname))return fetch(api.origin+u.pathname+u.search)
  if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/socket.io'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try{
 for(const [w,bn] of [[320,true],[360,false],[768,true],[1280,false]] as [number,boolean][]){
  const ctx=await browser.newContext({viewport:{width:w,height:850}});if(bn)await ctx.addInitScript(()=>localStorage.setItem('zylod:device-prefs:v1',JSON.stringify({language:'bn'})))
  const page=await ctx.newPage();page.setDefaultTimeout(17000)
  await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
  await page.goto(site.url.origin);const open=page.getByRole('button',{name:bn?'পণ্যের সব প্রশ্ন দেখুন':'Read all product questions'});await open.waitFor()
  assert((await page.locator('body').innerText()).toLowerCase().includes(bn?'৫৪টি প্রশ্ন':'54 questions'))
  await open.focus();await open.press('Enter')
  const more=page.getByRole('button',{name:bn?'আরও প্রশ্ন দেখুন':'Show more questions'});await more.waitFor()
  assert.equal(await page.getByTestId('product-question').count(),20)
  if(w===320){await page.route('**/qa?**',r=>new URL(r.request().url()).searchParams.has('cursor')?r.fulfill({status:503,body:'{}'}):r.continue());await more.click();await page.getByRole('alert').waitFor();assert.equal(await page.getByTestId('product-question').count(),20);await page.unroute('**/qa?**')}
  await more.focus();await more.press('Enter');await page.waitForFunction(()=>document.querySelectorAll('[data-testid=product-question]').length===40)
  await page.getByRole('button',{name:bn?'উত্তর দেওয়া হয়েছে · ৩':'Answered · 3',exact:true}).click()
  await page.waitForFunction(()=>document.querySelectorAll('[data-testid=product-question]').length===3)
  const text=await page.locator('body').innerText();assert(text.includes(bn?'প্ল্যাটফর্ম প্রশাসকের উত্তর':'Platform administrator answer')&&text.includes(bn?'নথিভুক্ত উত্তর':'Recorded answer'))
  await page.getByRole('button',{name:bn?'সব · ৫৪':'All · 54',exact:true}).click()
  await page.getByRole('searchbox').fill('100%_cotton');await page.getByRole('heading',{name:'Which original 100%_cotton batch?'}).waitFor()
  assert.equal(await page.getByTestId('product-question').count(),1);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.getByRole('button',{name:bn?'পণ্যের প্রশ্নোত্তরে যান':'Open product Q&A'}).click()
  await open.waitFor();assert((await page.locator('body').innerText()).toLowerCase().includes(bn?'৫৪টি প্রশ্ন':'54 questions'))
  console.log('PASS '+w+'px '+(bn?'BN':'EN')+' live preview → archive → correct desktop/mobile PDP question tab; complete overdue-row search, literal pack text, recorded author, counts, pagination'+(w===320?' and failed page retry.':'.'))
  await ctx.close()
 }
 }finally{await browser.close();site.stop(true)}
}finally{await db.$disconnect()}
