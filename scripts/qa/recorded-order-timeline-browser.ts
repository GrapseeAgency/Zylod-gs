// Optional, called only from the isolated timeline smoke; actual React, CSS,
// cookie, order API. No production site or browser profile.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

export async function verifyTimelinePage(origin:string,orderId:string,token:string) {
  const core=await import(process.env.QA_PLAYWRIGHT_CORE || 'playwright-core')
  const entry=`
    import {createRoot} from 'react-dom/client';import {createElement} from 'react';
    import {OrderTimelinePage} from '@/components/pages/order-timeline-page';
    createRoot(document.querySelector('#app')).render(createElement(OrderTimelinePage,{pageParams:{orderId:${JSON.stringify(orderId)}}}));
  `
  const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})
  const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
  const site=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req) {
    const u=new URL(req.url)
    if(u.pathname==='/page.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
    if(u.pathname==='/page.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
    if(u.pathname==='/api/orders/'+orderId)return fetch(origin+u.pathname,{headers:req.headers})
    if(u.pathname.startsWith('/api/'))return new Response(null,{status:404})
    return new Response('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/page.css"></head><body><div id="app"></div><script src="/page.js"></script></body></html>',{headers:{'Content-Type':'text/html'}})
  }})
  const browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
  try {
    for(const width of [360,1280]) {
      const ctx=await browser.newContext({viewport:{width,height:810}})
      await ctx.addCookies([{name:'auth-token',value:token,url:site.url.origin}])
      const page=await ctx.newPage()
      await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
      await page.goto(site.url.href)
      await page.getByRole('heading',{name:'Buyer confirmed receipt',exact:true}).waitFor()
      assert.equal(await page.getByRole('heading',{name:'Buyer confirmed receipt',exact:true}).count(),1)
      await page.getByRole('heading',{name:'Shipment status: Cancelled',exact:true}).waitFor()
      await page.getByRole('heading',{name:'Shipment status: Delivered',exact:true}).waitFor()
      await page.getByText('Retained carton packing record',{exact:true}).waitFor()
      const text=await page.locator('body').innerText()
      assert(text.includes('2 shipments from 2 suppliers'))
      assert(!text.includes('signed for by the recipient')&&!text.includes('Payment pending'))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
      const refresh=page.getByRole('button',{name:'Refresh timeline'})
      await refresh.focus()
      const next=page.waitForResponse(r=>r.url().endsWith('/api/orders/'+orderId)&&r.status()===200)
      await page.keyboard.press('Enter');await next
      await ctx.close()
      console.log('PASS '+width+'px styled buyer timeline: distinct recorded receipt, both current statuses, actual packing note, two supplier IDs and keyboard refresh.')
    }
  } finally {await browser.close();site.stop(true)}
}
