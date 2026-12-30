// Called by search-option-sku-smoke.ts after its guarded disposable fixture is ready.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
export async function runSkuBrowser(api:URL,fixture:{listing:string;option:string;duplicate:string;code:string;ambiguous:string}){
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {useNavigationStore as store} from '@/store/navigation-store';import {HeroIntelligentSearch} from '@/components/home/hero-intelligent-search';import {CategoryTabsAndProducts} from '@/components/home/category-tabs-products';import {SearchSuggestionsPage} from '@/components/pages/search-suggestions-page';import {SearchResultsPage} from '@/components/pages/search-results-page';import {MobileSearchBar} from '@/components/mobile/mobile-search-bar';import {ProductDetailPage} from '@/components/pages/product-detail-page';
 const surface=location.pathname.split('/')[1];if(surface==='results')store.setState({currentPage:'search-results',pageParams:{query:new URL(location.href).searchParams.get('query')}});
 function App(){const view=store(s=>s.currentPage);return createElement(view==='product-detail'?ProductDetailPage:surface==='hero'?HeroIntelligentSearch:surface==='mobile'?MobileSearchBar:surface==='desktop'?CategoryTabsAndProducts:surface==='results'?SearchResultsPage:SearchSuggestionsPage)}createRoot(document.querySelector('#app')).render(createElement(App));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){
  const u=new URL(req.url)
  if(u.pathname==='/page.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/page.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  const permitted=['/api/search/suggestions','/api/categories','/api/products/'+fixture.listing,'/api/products/'+fixture.duplicate]
  if(req.method==='GET'&&(permitted.includes(u.pathname)||(u.pathname==='/api/products'&&u.searchParams.has('search'))))return fetch(api.origin+u.pathname+u.search)
  if(u.pathname.startsWith('/api/'))return Response.json({error:'Unrelated route disabled for isolated check'},{status:503})
  return new Response('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/page.css"></head><body><div id="app"></div><script src="/page.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try {
  for(const [surface,width,ambiguous] of [['hero',360,false],['standalone',360,false],['mobile',320,false],['desktop',1280,false],['results',1280,false],['results',360,true]] as [string,number,boolean][]){
   const ctx=await browser.newContext({viewport:{width,height:850}}),page=await ctx.newPage()
   page.setDefaultTimeout(12000)
   page.on('pageerror',(e:Error)=>console.error('Browser '+surface+': '+e.message.slice(0,180)))
   await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
   const query=(ambiguous?fixture.ambiguous:fixture.code).toLowerCase()
   await page.goto(site.url.origin+'/'+surface+'?query='+encodeURIComponent(query))
   if(surface!=='results')await page.getByRole('textbox').first().fill(query)
   const item=page.getByRole(surface==='results'?'link':'button').filter({hasText:ambiguous?'Doubled cloth':'Loom fabric'}).first()
   await item.waitFor();const before=(await item.innerText()).replace(/\s+/g,' ')
   if(ambiguous){assert(before.includes('2 matching options')&&before.includes('14')&&before.includes('9'),before)}
   else {assert(before.includes('Blue')&&before.includes('74.50')&&!before.includes('–'),before)}
   await item.click()
   await page.waitForURL(u=>u.searchParams.get('page')==='product-detail')
   const url=new URL(page.url());assert.equal(url.searchParams.get('productId'),ambiguous?fixture.duplicate:fixture.listing)
   if(ambiguous){
    assert.equal(url.searchParams.has('variantId'),false);await page.getByRole('button',{name:/^Color: Navy\b/}).waitFor()
    assert.equal(await page.getByRole('button',{name:/^Color: Navy\b/}).getAttribute('aria-pressed'),'false')
    assert.equal(await page.getByRole('button',{name:/^Color: Black\b/}).getAttribute('aria-pressed'),'false')
   }else{
    assert.equal(url.searchParams.get('variantId'),fixture.option)
    const blue=page.getByRole('button',{name:/^Color: Blue\b/});await blue.waitFor();assert.equal(await blue.getAttribute('aria-pressed'),'true')
    assert.equal(await page.getByRole('button',{name:/^Color: Red\b/}).getAttribute('aria-pressed'),'false')
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   console.log('PASS real '+surface+' '+width+'px → PDP: '+(ambiguous?'two matches shown, no variant guessed.':'exact blue SKU displayed at its own rate and selected; cheaper sibling not selected.'))
   await ctx.close()
  }
 }finally{await browser.close();site.stop(true)}
}
