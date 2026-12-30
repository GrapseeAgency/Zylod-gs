import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
export async function runSettlementScreens(api:URL,x:{id:string;token:string;first:string;other:string;cart:string[]}) {
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {CheckoutPage} from '@/components/pages/checkout-page';import {BuyNowPage} from '@/components/pages/buy-now-page';const path=location.pathname.slice(1);createRoot(document.getElementById('app')).render(path==='single'||path==='other'?createElement(BuyNowPage,{pageParams:{productId:path==='single'?${JSON.stringify(x.first)}:${JSON.stringify(x.other)},quantity:path==='single'?'1.25':'0.25'}}):createElement(CheckoutPage,{pageParams:{attempt:crypto.randomUUID(),cartItems:path==='combined'?${JSON.stringify(x.cart.join(','))}:${JSON.stringify(x.cart[0])}}}));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(req.method==='GET'&&['/api/products/'+x.first,'/api/products/'+x.other,'/api/cart','/api/addresses'].includes(u.pathname))return fetch(api.origin+u.pathname+u.search,{headers:{cookie:req.headers.get('cookie')||''}})
  if(u.pathname.startsWith('/api/'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try{
  for(const [width,path,expected] of [[360,'single','12.53'],[1280,'other','1.26'],[360,'selected','12.53'],[1280,'combined','25.05']] as [number,string,string][]){
   const ctx=await browser.newContext({viewport:{width,height:850}})
   await ctx.addCookies([{name:'auth-token',value:x.token,url:site.url.origin}])
   await ctx.addInitScript((id:string)=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{user:{id,userType:'buyer'},isAuthenticated:true,token:null},version:0})),x.id)
   const page=await ctx.newPage();page.setDefaultTimeout(12000);await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
   await page.goto(site.url.origin+'/'+path)
   const label=page.locator('span:visible').filter({hasText:/^(?:total excluding separate shipping|total excluding unquoted shipping|total .goods \+ shipping.)$/i}).first()
   try{await label.waitFor();assert((await label.locator('..').innerText()).includes('৳'+expected))}catch(e){console.error('Visible total labels:',(await page.locator('body').innerText()).split('\n').filter(t=>/total|shipping|cart|BDT|৳/.test(t)).slice(-24).join(' | '));throw e}
   console.log('PASS '+width+'px '+path+': real checkout displays ৳'+expected+' without treating separate freight as included.');await ctx.close()
  }
 }finally{await browser.close();site.stop(true)}
}
