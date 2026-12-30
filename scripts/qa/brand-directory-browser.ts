import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
export async function runBrandBrowser(api:URL,x:{baseline:boolean;target:string;product:string}){
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {useNavigationStore as store} from '@/store/navigation-store';import {WebLocaleProvider} from '@/lib/web-locale';import {BrandShowcasePage} from '@/components/pages/brand-showcase-page';import {CategoryProductsPage} from '@/components/pages/category-products-page';const q=new URL(location.href).searchParams;store.setState({currentPage:'brand-showcase',pageParams:q.has('brand')?{brand:q.get('brand')}:{}});
 function App(){const current=store(s=>s.currentPage);return createElement(WebLocaleProvider,null,createElement(current==='category-products'?CategoryProductsPage:BrandShowcasePage))}createRoot(document.querySelector('#app')).render(createElement(App));`
 const script=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({port:0,hostname:'127.0.0.1',fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(script.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(req.method==='GET'&&['/api/brands','/api/categories','/api/products'].includes(u.pathname))return fetch(api.origin+u.pathname+u.search)
  if(u.pathname.startsWith('/api/'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({headless:true,executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']})
 try{
 for(const [w,bn] of (x.baseline?[[360,false]]:[[320,false],[360,true],[768,false],[1280,true]]) as [number,boolean][]){
  const ctx=await browser.newContext({viewport:{width:w,height:850}}),page=await ctx.newPage();page.setDefaultTimeout(15000)
  if(bn)await ctx.addInitScript(()=>localStorage.setItem('zylod:device-prefs:v1',JSON.stringify({language:'bn'})))
  await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
  await page.goto(site.url.origin+(bn?'/?bn=1':'/'))
  if(x.baseline){
   const old=page.getByRole('button',{name:'Explore '+x.target,exact:true});await old.waitFor()
   assert((await page.locator('body').innerText()).includes('60 verified brands'))
   const req=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/products');await old.click();const response=await req;assert(!new URL(response.url()).searchParams.has('brand'))
   assert((await response.json()).data.some((row:any)=>row.brand!==x.target));console.log('BASELINE actual brand screen invents verification for 60 names and brand click loads other brands.');await ctx.close();continue
  }
  const more=page.getByRole('button',{name:bn?'আরও ব্র্যান্ড দেখুন':'Show more brands',exact:true});await more.waitFor()
  const firstCount=await page.getByTestId('brand-entry').count();assert.equal(firstCount,24)
  if(w===320){
   await page.route('**/api/brands?**',r=>new URL(r.request().url()).searchParams.has('cursor')?r.fulfill({status:503,body:'{}',contentType:'application/json'}):r.continue())
   await more.focus();await more.press('Enter');await page.getByRole('alert').waitFor();assert.equal(await page.getByTestId('brand-entry').count(),24)
   await page.unroute('**/api/brands?**');await more.click()
  }else{await more.focus();await more.press('Enter')}
  await page.waitForFunction(()=>document.querySelectorAll('[data-testid=brand-entry]').length>24)
  const search=page.getByRole('searchbox');await search.fill(x.target)
  const row=page.getByTestId('brand-entry').filter({hasText:x.target});await row.waitFor()
  assert.equal(await page.getByTestId('brand-entry').count(),1)
  const text=await row.innerText();assert(text.includes('Zebra checked cloth')&&text.includes('74.50')&&text.includes('12 pcs'),text)
  assert(!text.includes('verified brand'));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const request=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/products')
  await row.getByRole('button',{name:bn?'পণ্য দেখুন':'View listings',exact:true}).click()
  const response=await request;assert.equal(new URL(response.url()).searchParams.get('brand'),x.target)
  assert.equal((await response.json()).pagination.total,3);await page.getByText('Zebra checked cloth',{exact:true}).first().waitFor()
  assert.equal(await page.getByText('Woven shade 1',{exact:true}).count(),0);assert((await page.getByRole('heading',{level:1}).innerText()).includes(x.target))
  console.log('PASS '+w+'px '+(bn?'BN':'EN')+': real continuation, matching search, representative 12-piece quote, click into only this exact brand'+(w===320?', retained earlier page on failed continuation and retry.':'.'));await ctx.close()
 }
 }finally{await browser.close();site.stop(true)}
}
