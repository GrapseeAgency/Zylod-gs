import assert from 'node:assert/strict'
import {realpathSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const api=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||api.protocol!=='http:'||!['localhost','127.0.0.1'].includes(api.hostname)||api.pathname!=='/'||api.username||api.password||api.search||api.hash||!file.startsWith(realpathSync(tmpdir())+sep)||realpathSync(file)!==file)throw Error('Disposable fresh loopback catalog required')
const db=new PrismaClient()
try{
 assert.equal(await db.dmcaReports.count(),0)
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {DmcaSubmitPage} from '@/components/pages/dmca-submit-page';createRoot(document.querySelector('#app')).render(createElement(DmcaSubmitPage));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(req.method==='POST'&&u.pathname==='/api/legal/dmca')return fetch(api.origin+u.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:await req.text()})
  if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/socket.io'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try{
 for(const width of [360,1280]){
   const ctx=await browser.newContext({viewport:{width,height:800}}),page=await ctx.newPage()
   await page.route('**/*',route=>new URL(route.request().url()).origin===site.url.origin?route.continue():route.abort())
   await page.goto(site.url.origin)
   for(const [label,value] of [['Full Legal Name','Synthetic Fixture'],['Corporate Email','fixture@example.invalid'],['Copyright / Brand Owner','Fixture owner'],['Infringing Listing URL','https://listing.example.invalid/item'],['Description of Original Work','Synthetic test record only.']])await page.getByLabel(label,{exact:false}).fill(value)
   await page.getByRole('checkbox').check()
   if(width===360)await page.route('**/api/legal/dmca',async route=>{const actual=await route.fetch();assert.equal(actual.status(),201);await route.abort()})
   const submit=page.getByRole('button',{name:'Submit DMCA Takedown Notice'});await submit.focus();await submit.press('Enter')
   if(width===360){await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/may already be recorded/);assert.equal(await page.getByRole('heading',{name:'DMCA Notice Received'}).count(),0)}
   else{await page.getByRole('heading',{name:'DMCA Notice Received'}).waitFor();const saved=await db.dmcaReports.findFirstOrThrow({orderBy:{createdAt:'desc'}}),body=await page.locator('body').innerText();assert(body.includes('DMCA-'+saved.id.slice(-8).toUpperCase()));assert(!/72 hours|enforcement action/.test(body))}
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await ctx.close()
 }
 assert.equal(await db.contactSubmissions.count(),2);assert.equal(await db.dmcaReports.count(),2)
 console.log('PASS actual guest form at 360/1280: tab/Enter on signed submission, lost response after real commit shown as unconfirmed without a second write; successful reference equals stored claim; no enforcement or deadline claim.')
 }finally{await browser.close();site.stop(true)}
}finally{await db.$disconnect()}
