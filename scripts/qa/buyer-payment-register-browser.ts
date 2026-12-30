// Real browser entry rehearsal using only disposable, signed wallet reads.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

export async function run({db,origin,buyerToken}:any){
  const core=await import(process.env.QA_PLAYWRIGHT_CORE || 'playwright-core')
  const js=await build({stdin:{contents:`
    import {createRoot} from 'react-dom/client'
    import {useNavigationStore} from '@/store/navigation-store'
    import {WebLocaleProvider} from '@/lib/web-locale'
    import History from '@/components/pages/payment-history-page'

    const initial=new URLSearchParams(location.search).get('page')||'payment-history'
    useNavigationStore.setState({currentPage:initial,pageParams:Object.fromEntries(new URLSearchParams(location.search))})
    function Shell(){const page=useNavigationStore(s=>s.currentPage);return <WebLocaleProvider>{page==='payment-history'?<History/>:<span data-arrived={page}>navigation destination</span>}</WebLocaleProvider>}
    createRoot(document.getElementById('app')).render(<Shell/>)
  `,resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,write:false,tsconfig:'tsconfig.json',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})
  const file=resolve('src/app/globals.css')
  const css=await postcss([tailwind()]).process(readFileSync(file,'utf8').replace(/^@import url\([\s\S]*?\);/m,''),{from:file})
  const pageServer=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(request){
    const u=new URL(request.url)
    if(u.pathname==='/app.js')return new Response(js.outputFiles[0].contents,{headers:{'content-type':'text/javascript'}})
    if(u.pathname==='/app.css')return new Response(css.css,{headers:{'content-type':'text/css'}})
    if(u.pathname.startsWith('/api/'))return fetch(origin+u.pathname+u.search,{headers:request.headers})
    return new Response('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="app"></div><script src="/app.js"></script></body></html>',{headers:{'content-type':'text/html;charset=utf-8'}})
  }})
  const browser=await core.chromium.launch({executablePath:process.env.QA_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']})
  try{
    for(const [width,lang] of [[360,'en'],[1280,'bn']] as const){
      await db.userSettings.upsert({where:{userId:'payment-history-buyer'},create:{userId:'payment-history-buyer',language:lang},update:{language:lang}})
      const ctx=await browser.newContext({viewport:{width,height:840}}),p=await ctx.newPage(),L=(en:string,bn:string)=>lang==='bn'?bn:en
      await ctx.addCookies([{name:'auth-token',value:buyerToken,url:pageServer.url.origin}])
      await p.addInitScript(()=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{isAuthenticated:true,token:null,user:{id:'payment-history-buyer',userType:'supplier'}},version:0})))
      await p.route('**/*',r=>new URL(r.request().url()).origin===pageServer.url.origin?r.continue():r.abort())
      await p.goto(pageServer.url.origin)
      const more=p.getByRole('button',{name:L('Load more payment records','আরও পেমেন্ট দেখুন')})
      await more.waitFor();assert.equal(await p.locator('[data-payment-row]').count(),20)
      const interrupt=async(r:any)=>new URL(r.request().url()).searchParams.has('cursor')?r.fulfill({status:503,contentType:'application/json',body:'{}'}):r.continue()
      await p.route('**/api/payments/history?**',interrupt);await more.focus();await p.keyboard.press('Enter')
      const retry=p.getByRole('button',{name:L('Retry','আবার চেষ্টা করুন')})
      await retry.waitFor();assert.equal(await p.locator('[data-payment-row]').count(),20)
      await p.unroute('**/api/payments/history?**',interrupt);await retry.click()
      await p.waitForFunction(()=>document.querySelectorAll('[data-payment-row]').length===40);await more.click()
      await p.waitForFunction(()=>document.querySelectorAll('[data-payment-row]').length===54)
      await p.getByLabel(L('Payment record status','পেমেন্টের অবস্থা')).selectOption('pending')
      await p.getByLabel(L('Method','মাধ্যম')).selectOption('bank_transfer')
      const apply=p.getByRole('button',{name:L('Apply filters','ফিল্টার প্রয়োগ')})
      await apply.click();await p.waitForFunction(()=>document.querySelectorAll('[data-payment-row]').length===1)
      const pending=p.locator('[data-payment-row="two-SAME1234"]')
      const attempt=await pending.innerText();assert(attempt.includes(L('৳5.25','৳৫.২৫')) && attempt.includes(L('No recorded payment time','পরিশোধের সময় নথিভুক্ত নেই')))
      const detailRoute='**/api/payments/history/two-SAME1234'
      await p.route(detailRoute,r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}));await pending.click()
      const dialog=p.getByRole('dialog');await dialog.getByRole('alert').waitFor();assert.equal(await dialog.locator('dl').count(),0)
      await p.unroute(detailRoute);await dialog.getByRole('button',{name:L('Retry','আবার চেষ্টা করুন')}).click()
      await dialog.locator('[data-payment-detail="two-SAME1234"]').waitFor();const facts=await dialog.innerText()
      assert(facts.includes('ORIGINAL-CLAIM-9')&&facts.includes(L('৳15.00','৳১৫.০০'))&&facts.includes(L('This is not a successful payment receipt','এটি সফল পেমেন্টের রসিদ নয়')))
      await p.keyboard.press('Escape');await pending.waitFor()
      await p.getByLabel(L('Payment record status','পেমেন্টের অবস্থা')).selectOption('success')
      await p.getByLabel(L('Recorded payment date from (Dhaka)','পরিশোধের তারিখ শুরু (ঢাকা)')).fill('2026-06-10')
      await p.getByLabel(L('Recorded payment date to (Dhaka)','পরিশোধের তারিখ শেষ (ঢাকা)')).fill('2026-06-10');await apply.click()
      await p.locator('[data-payment-row="one-SAME1234"]').click();await dialog.locator('[data-payment-detail="one-SAME1234"]').waitFor()
      const success=await dialog.innerText();assert(success.includes(L('Not recorded','নথিভুক্ত নেই'))&&success.includes(L('৳10.00','৳১০.০০'))&&success.includes(L('৳42.25','৳৪২.২৫'))&&!success.includes('PAY-SAME1234'))
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await dialog.getByRole('button',{name:L('Open order statement','অর্ডারের বিবরণী')}).click()
      await p.locator('[data-arrived="order-invoice"]').waitFor()
      assert.equal(new URL(p.url()).searchParams.get('orderId'),'registered-order')
      await ctx.close();console.log('PASS actual payment history page '+width+' '+lang+': 54 rows, keyboard continuation recovery, current selected record only after fresh retry, two distinct receipts, Bangla/English order amounts and precise date; no live account, debit or provider.')
    }
  }finally{await browser.close();pageServer.stop()}
}
