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
 const buyer=await account('buyer'),userId=buyer.user.id
 const profile=await db.supplierProfiles.create({data:{userId,companyName:'Synthetic dual role',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const wallet=await db.wallets.upsert({where:{userId},create:{userId,currency:'BDT',balance:201.03},update:{currency:'BDT',balance:201.03}})
 await db.buyerPayouts.create({data:{userId,amount:65.01,status:'pending',method:'bank_transfer'}})
 await db.sellerPayouts.create({data:{supplierId:profile.id,amount:55.01,status:'processing',method:'bank_transfer'}})
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {useAuthStore as auth} from '@/store/auth-store';import {WithdrawMoneyPage} from '@/components/pages/withdraw-money-page';import {BalanceOverviewPage} from '@/components/pages/balance-overview-page';import {ApplyCreditsPage} from '@/components/pages/apply-credits-page';const fixture=JSON.parse(sessionStorage.getItem('fixture'));auth.getState().login(fixture.user,fixture.token);const view=new URL(location.href).searchParams.get('view');createRoot(document.querySelector('#app')).render(createElement(view==='balance'?BalanceOverviewPage:view==='credit'?ApplyCreditsPage:WithdrawMoneyPage));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if(['/api/buyer/withdrawals','/api/wallet/balance','/api/profile/language','/api/wallet/withdrawal-filings'].includes(u.pathname)&&['GET','POST'].includes(req.method))return fetch(api.origin+u.pathname+u.search,{method:req.method,headers:{'Content-Type':'application/json',Cookie:req.headers.get('cookie')||'',Authorization:req.headers.get('authorization')||''},...(req.method==='POST'?{body:await req.text()}:{})})
  if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/socket.io'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try{
 for(const width of [320,360,768,1280]){
   await db.wallets.update({where:{id:wallet.id},data:{currency:'BDT',balance:201.03}})
   const ctx=await browser.newContext({viewport:{width,height:850}})
   await ctx.addInitScript(x=>sessionStorage.setItem('fixture',JSON.stringify(x)),{user:buyer.user,token:buyer.token})
   await ctx.addCookies([{name:'auth-token',value:buyer.token,url:site.url.origin,httpOnly:true,sameSite:'Lax'}])
   const page=await ctx.newPage();page.setDefaultTimeout(15000)
   await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
   await page.goto(site.url.origin);const max=page.getByRole('button',{name:'Withdraw Max'});await max.waitFor()
   await page.waitForFunction(()=>document.body.innerText.includes('৳81.01'))
   await max.focus();await max.press('Enter');const amt=page.getByRole('textbox',{name:'Payout amount in BDT'});assert.equal(await amt.inputValue(),'81.01')
   await amt.fill('৮১.০২');assert(await page.getByRole('button',{name:'Review withdrawal request'}).isDisabled())
   await amt.fill('৮১.০১');assert(!(await page.getByRole('button',{name:'Review withdrawal request'}).isDisabled()))
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   for(const view of ['balance','credit']){await page.goto(site.url.origin+'?view='+view);await page.waitForFunction(()=>document.body.innerText.includes('৳81.01'))}
   await db.wallets.update({where:{id:wallet.id},data:{currency:'USD'}})
   await page.goto(site.url.origin);await page.getByText(/This wallet is not in BDT/).waitFor();assert((await page.locator('body').innerText()).includes('USD 201.03'));assert((await page.locator('body').innerText()).includes('৳120.02'));assert(await page.getByRole('button',{name:'Withdraw Max'}).isDisabled());assert(await page.getByRole('button',{name:'Review withdrawal request'}).isDisabled())
   for(const view of ['balance','credit']){await page.goto(site.url.origin+'?view='+view);await page.getByText(view==='balance'?/No BDT amount is available/:/No verified BDT amount is available/).waitFor();assert(!(await page.locator('body').innerText()).includes('৳201.03'))}
   await ctx.close()
 }
 assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.buyerPayouts.count(),1);assert.equal(await db.sellerPayouts.count(),1)
 console.log('PASS actual withdrawal / balance overview / checkout-credit displays at 320,360,768,1280: one 81.01 BDT limit after both 120.02 holds, Bengali exact input and keyboard max, original USD 201.03 distinct from BDT holds, incompatible form gated, no invented balance or submission.')
 }finally{await browser.close();site.stop(true)}
}finally{await db.$disconnect()}
