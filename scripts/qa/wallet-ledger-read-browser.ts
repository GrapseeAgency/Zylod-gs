// Real browser entry rehearsal using only disposable, signed wallet reads.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

export async function run({db,origin,buyerToken,foreignToken}:any){
  const core=await import(process.env.QA_PLAYWRIGHT_CORE || 'playwright-core')
  const js=await build({stdin:{contents:`
    import {createRoot} from 'react-dom/client'
    import {useNavigationStore} from '@/store/navigation-store'
    import {WebLocaleProvider} from '@/lib/web-locale'
    import History from '@/components/pages/transaction-history-page'
    import Detail from '@/components/pages/transaction-detail-page'
    const initial=new URLSearchParams(location.search).get('page')||'transaction-history'
    useNavigationStore.setState({currentPage:initial,pageParams:Object.fromEntries(new URLSearchParams(location.search))})
    function Shell(){const page=useNavigationStore(s=>s.currentPage);return <WebLocaleProvider>{page==='transaction-detail'?<Detail/>:<History/>}</WebLocaleProvider>}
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
    for(const [width,lang] of [[320,'bn'],[360,'en'],[768,'bn'],[1440,'en']] as const){
      await db.userSettings.upsert({where:{userId:'ledger-buyer'},create:{userId:'ledger-buyer',language:lang},update:{language:lang}})
      const ctx=await browser.newContext({viewport:{width,height:840}})
      const p=await ctx.newPage(),L=(en:string,bn:string)=>lang==='bn'?bn:en
      await ctx.addCookies([{name:'auth-token',value:buyerToken,url:pageServer.url.origin}])
      await p.addInitScript((language:string)=>localStorage.setItem('zylod:device-prefs:v1',JSON.stringify({language})),lang)
      await p.addInitScript(()=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{user:{id:'ledger-buyer',userType:'buyer'},isAuthenticated:true,token:null},version:0})))
      await p.route('**/*',r=>new URL(r.request().url()).origin===pageServer.url.origin?r.continue():r.abort())
      await p.goto(pageServer.url.origin)
      const more=p.getByRole('button',{name:L('Load older entries','পুরোনো লেনদেন দেখুন')})
      await more.waitFor();assert.equal(await p.locator('[data-wallet-entry]').count(),20)
      const filter=async(r:any)=>new URL(r.request().url()).searchParams.has('cursor')?r.fulfill({status:503,contentType:'application/json',body:'{}'}):r.continue()
      await p.route('**/api/wallet/transactions?**',filter);await more.focus();await p.keyboard.press('Enter')
      const retry=p.getByRole('button',{name:L('Retry','আবার চেষ্টা করুন')});await retry.waitFor();assert.equal(await p.locator('[data-wallet-entry]').count(),20)
      await p.unroute('**/api/wallet/transactions?**',filter);await retry.click()
      await p.waitForFunction(()=>document.querySelectorAll('[data-wallet-entry]').length===40);await more.click()
      await p.waitForFunction(()=>document.querySelectorAll('[data-wallet-entry]').length===51)
      await p.getByLabel(L('Reference or description','রেফারেন্স বা বিবরণ')).fill('SAME1234')
      await p.getByLabel(L('Direction','দিক')).selectOption('debit')
      await p.getByLabel(L('From (Dhaka)','শুরু (ঢাকা)')).fill('2026-06-10')
      await p.getByLabel(L('To (Dhaka)','শেষ (ঢাকা)')).fill('2026-06-10')
      await p.getByRole('button',{name:L('Apply filters','ফিল্টার প্রয়োগ')}).click()
      const row=p.locator('[data-wallet-entry="qa-b-SAME1234"]');await row.waitFor()
      await p.waitForFunction(()=>document.querySelectorAll('[data-wallet-entry]').length===1)
      assert((await row.innerText()).includes(L('−৳8.25','−৳৮.২৫')))
      assert((await row.innerText()).includes(L('৳104.00','৳১০৪.০০')))
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await row.click();await p.locator('[data-wallet-record="qa-b-SAME1234"]').waitFor()
      const receipt=await p.locator('main').innerText();assert(receipt.includes('qa-b-SAME1234'))
      assert(receipt.includes(L('Not established by this entry','এই নথি থেকে নিশ্চিত নয়')) && receipt.includes(L('Not recorded','নথিভুক্ত নেই')))
      assert(!(await p.locator('dl').innerText()).includes('bKash'))
      for(const [id,signed] of [['qa-zero',L('৳0.00','৳০.০০')],['qa-a-SAME1234',L('+৳12.25','+৳১২.২৫')],['qa-linked-payout',L('−৳10.00','−৳১০.০০')]]){
        await p.goto(pageServer.url.origin+'/?page=transaction-detail&id='+id)
        await p.locator('main[lang="'+lang+'"] [data-wallet-record="'+id+'"]').waitFor()
        assert.equal(await p.locator('[data-wallet-record]').innerText(),signed)
        const facts=await p.locator('dl').innerText()
        if(id==='qa-linked-payout'){assert(facts.includes('•••• 6789'));assert(!facts.includes('০১২৩-৪৫৬৭-৮৯'));assert(facts.includes(L('Operator-attested payout','অপারেটরের নথিতে নিশ্চিত')))}
        if(id==='qa-a-SAME1234')assert(facts.includes('bank_transfer'))
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      }
      await p.goto(pageServer.url.origin+'/?page=transaction-detail&id=qa-unmatched');await p.locator('[data-wallet-record="qa-unmatched"]').waitFor()
      assert.equal(await p.locator('[data-wallet-record]').innerText(),L('+12.25 (currency not recorded)','+১২.২৫ (মুদ্রা নথিভুক্ত নেই)'));assert(!(await p.locator('dl').innerText()).includes('bank_transfer'))
      await p.goto(pageServer.url.origin+'/?page=transaction-detail&id=qa-missing');await p.getByText(L('Entry not found.','লেনদেনটি পাওয়া যায়নি।')).waitFor()
      await ctx.close();console.log('PASS Chromium '+width+' '+lang+': 51 real ledger rows, failed cursor and keyboard retry, midnight/debit search, exact permanent reference and unknowns, neutral zero, credited source, masked attested payout; no external requests.')
    }
    const ctx=await browser.newContext({viewport:{width:360,height:800}})
    await ctx.addCookies([{name:'auth-token',value:foreignToken,url:pageServer.url.origin}])
    const p=await ctx.newPage()
    await p.addInitScript(()=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{user:{id:'foreign-ledger-buyer',userType:'buyer'},isAuthenticated:true,token:null},version:0})))
    await p.route('**/*',r=>new URL(r.request().url()).origin===pageServer.url.origin?r.continue():r.abort())
    await p.goto(pageServer.url.origin);await p.locator('[data-wallet-entry="qa-foreign"]').click()
    await p.locator('[data-wallet-record="qa-foreign"]').waitFor();assert.equal(await p.locator('[data-wallet-record]').innerText(),'+USD 7.25')
    await ctx.close()
  }finally{await browser.close();pageServer.stop()}
}
