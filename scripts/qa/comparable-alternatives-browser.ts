import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
export async function runAlternativeBrowser(api:URL,f:{baseline:boolean;anchor:string;foreign:string;silk:string}){
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {useNavigationStore as store} from '@/store/navigation-store';import {WebLocaleProvider} from '@/lib/web-locale';import {RelatedProductsRail} from '@/components/shared/related-products-rail';import {SimilarProductsPage} from '@/components/pages/similar-products-page';import {ProductComparisonPage} from '@/components/pages/product-comparison-page';function App(){const page=store(s=>s.currentPage);return createElement(WebLocaleProvider,null,page==='product-comparison'?createElement(ProductComparisonPage):page==='similar-products'?createElement(SimilarProductsPage):createElement(RelatedProductsRail,{productId:${JSON.stringify(f.anchor)}}))}createRoot(document.getElementById('app')).render(createElement(App));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(req.method==='GET'&&['/api/products/'+f.anchor+'/similar','/api/products/'+f.anchor+'/frequently-bought','/api/products/compare'].includes(u.pathname))return fetch(api.origin+u.pathname+u.search)
  if(u.pathname.startsWith('/api/'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try{for(const [width,bn] of [[360,false],[1280,true]] as [number,boolean][]){
  const ctx=await browser.newContext({viewport:{width,height:850}});if(bn)await ctx.addInitScript(()=>localStorage.setItem('zylod:device-prefs:v1',JSON.stringify({language:'bn'})))
  const page=await ctx.newPage();page.setDefaultTimeout(15000);await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
  await page.goto(site.url.href)
  const open=page.getByRole('button',{name:bn?'এই বিভাগের বিকল্প তুলনা করুন':'Compare category alternatives'});await open.focus();await open.press('Enter')
  const foreign=page.getByTestId('alternative-row').filter({hasText:'Foreign kilo'});await foreign.waitFor();const text=await foreign.innerText();assert(!text.includes('৳')&&!text.includes('100%'));assert(text.includes(bn?'দর ও শর্ত দেখুন':'View terms'))
  const more=page.getByRole('button',{name:bn?'আরও বিকল্প দেখুন':'Show more alternatives'});await more.click();await page.waitForFunction(()=>document.querySelectorAll('[data-testid=alternative-row]').length===16)
  const filter=page.getByRole('button',{name:bn?/একই প্যাক ও মুদ্রা/:/Same pack and currency/});await filter.focus();await filter.press('Enter')
  const silk=page.getByTestId('alternative-row').filter({hasText:'Actual twelve-piece yarn'});await silk.waitFor();assert.equal(await page.getByTestId('alternative-row').count(),3);assert((await silk.innerText()).includes('74.50'))
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const matrix=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/products/compare')
  await silk.getByRole('button',{name:bn?'পাশাপাশি তুলনা':'Compare side by side'}).click()
  const response=await matrix;assert.equal(response.status(),200);assert.equal(new URL(response.url()).searchParams.get('productIds'),f.anchor+','+f.silk)
  await page.getByText('Actual twelve-piece yarn',{exact:true}).first().waitFor();await page.getByText('Blue yarn',{exact:true}).first().waitFor()
  console.log('PASS '+width+'px '+(bn?'BN':'EN')+': actual PDP rail → 16 alternatives / 3 equal bases → correct two-listing comparison, USD unquoted.');await ctx.close()
 }}finally{await browser.close();site.stop(true)}
}
