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
 const at=new Date('2022-01-15T12:00:00Z'),make=(prefix:string,i:number)=>({id:prefix+String(i).padStart(3,'0'),amount:50.01,method:'bank_transfer',status:i===0?'legacy_pending_review':['pending','processing','completed','failed'][i%4],destination:'Private fixture destination '+prefix+i,reference:i%4===2?'fixture-'+prefix+i:null,createdAt:at})
 await db.buyerPayouts.createMany({data:Array.from({length:124},(_,i)=>({...make('B',i),userId}))});await db.sellerPayouts.createMany({data:Array.from({length:116},(_,i)=>({...make('S',i),supplierId:profile.id}))})
 await db.outboundTransferRecords.create({data:{referenceKey:randomUUID(),rail:'seller_payout',ledgerEntryId:'S002',beneficiaryUserId:userId,amount:50.01,method:'bank_transfer',reference:'fixture-S2',statementLocator:'PRIVATE TEST RECORD',settledAt:at,attestedById:userId}})
 const entry=`import {createRoot} from 'react-dom/client';import {createElement} from 'react';import {useAuthStore as auth} from '@/store/auth-store';import {WithdrawMoneyPage} from '@/components/pages/withdraw-money-page';import {WebLocaleProvider} from '@/lib/web-locale';const fixture=JSON.parse(sessionStorage.getItem('fixture'));auth.getState().login(fixture.user,fixture.token);createRoot(document.querySelector('#app')).render(createElement(WebLocaleProvider,null,createElement(WithdrawMoneyPage)));`
 const js=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env':'{}'}})
 const css=(await postcss([tailwind({base:process.cwd()})]).process(readFileSync('src/app/globals.css','utf8'),{from:resolve('src/app/globals.css')})).css
 const site=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(req){const u=new URL(req.url)
  if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'Content-Type':'application/javascript'}})
  if(u.pathname==='/app.css')return new Response(css,{headers:{'Content-Type':'text/css'}})
  if((['/api/buyer/withdrawals','/api/profile/language','/api/wallet/withdrawal-filings'].includes(u.pathname)||/^\/api\/wallet\/withdrawal-filings\/[BS][0-9]{3}$/.test(u.pathname))&&req.method==='GET')return fetch(api.origin+u.pathname+u.search,{method:req.method,headers:{'Content-Type':'application/json',Cookie:req.headers.get('cookie')||'',Authorization:req.headers.get('authorization')||''},...(req.method==='POST'?{body:await req.text()}:{})})
  if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/socket.io'))return Response.json({error:'Unrelated route disabled'},{status:503})
  return new Response('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'Content-Type':'text/html;charset=utf-8'}})
 }})
 const core=await import(process.env.QA_PLAYWRIGHT_CORE||'playwright-core'),browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
 try{
 for(const [width,bn] of [[320,true],[360,false],[768,true],[1280,false]] as [number,boolean][]){
   const ctx=await browser.newContext({viewport:{width,height:860}})
   await ctx.addInitScript(({fixture,bn})=>{sessionStorage.setItem('fixture',JSON.stringify(fixture));if(bn)localStorage.setItem('zylod:device-prefs:v1',JSON.stringify({language:'bn'}))},{fixture:{user:buyer.user,token:buyer.token},bn})
   await ctx.addCookies([{name:'auth-token',value:buyer.token,url:site.url.origin,httpOnly:true,sameSite:'Lax'}])
   const page=await ctx.newPage();page.setDefaultTimeout(18000)
   await page.route('**/*',r=>new URL(r.request().url()).origin===site.url.origin?r.continue():r.abort())
   await page.goto(site.url.origin);const list=page.getByRole('region',{name:bn?'উত্তোলন আবেদনের ইতিহাস':'Withdrawal request history'})
   const rows=list.getByTestId('withdrawal-filing'),more=list.getByRole('button',{name:bn?'পুরোনো আবেদন দেখুন':'Show older requests'})
   await more.waitFor();assert.equal(await rows.count(),20);assert(!(await list.innerText()).includes('Private fixture destination'))
   if(width===320){
    await page.route('**/api/wallet/withdrawal-filings?**',r=>new URL(r.request().url()).searchParams.has('cursor')?r.fulfill({status:503,body:'{}'}):r.continue())
    await more.click();await list.getByRole('alert').waitFor();assert.equal(await rows.count(),20)
    await page.unroute('**/api/wallet/withdrawal-filings?**')
    await list.getByRole('button',{name:bn?'আবার দেখুন':'Retry page'}).click();await page.waitForFunction(()=>document.querySelectorAll('[data-testid="withdrawal-filing"]').length===40)
   }
   while(await rows.count()<124){const before=await rows.count();await more.focus();await more.press('Enter');await page.waitForFunction(n=>document.querySelectorAll('[data-testid="withdrawal-filing"]').length>n,before)}
   const first=rows.filter({hasText:'B000'});await first.getByRole('button').click();await first.getByText(/Private fixture destination B0/).waitFor();assert((await first.innerText()).includes('legacy_pending_review'))
   assert(!(await list.innerText()).includes('PRIVATE TEST RECORD'))
   await list.getByRole('combobox',{name:bn?'আর্কাইভ':'Archive'}).selectOption('supplier')
   await page.waitForFunction(()=>document.querySelector('[data-testid="withdrawal-filing"]')?.textContent?.includes('S115'))
   await list.getByRole('combobox',{name:bn?'আবেদনের অবস্থা':'Request status'}).selectOption('completed')
   await page.waitForFunction(()=>document.querySelector('[data-testid="withdrawal-filing"]')?.textContent?.includes('S114'))
   await more.click();const exact=rows.filter({hasText:'S002'});await exact.getByRole('button').click()
   await exact.getByText(bn?/অপারেটরের নথিভুক্ত স্থানান্তর:/:/Operator-recorded transfer:/).waitFor();assert((await exact.innerText()).includes('fixture-S2'));assert(!(await exact.innerText()).includes('PRIVATE TEST RECORD'))
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await ctx.close()
   console.log('PASS '+width+'px '+(bn?'BN':'EN')+': actual withdrawal page traversed 124 buyer requests, older private detail, switched to its own supplier records and exact operator evidence; no invented ledger or external notice.')
 }
 assert.equal(await db.walletTransactions.count(),0)
 }finally{await browser.close();site.stop(true)}
}finally{await db.$disconnect()}
