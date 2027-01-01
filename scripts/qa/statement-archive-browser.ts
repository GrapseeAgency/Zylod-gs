// Optional component browser rehearsal used by statement-archive-smoke.ts.
// Mount actual supplier, buyer archive and printable entry points with their
// real stores, CSS, session cookie, locale route, HTTP handlers and scratch DB.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

export async function run({db,origin,sellerToken,buyerToken}:any){
  const core=await import(process.env.QA_PLAYWRIGHT_CORE || 'playwright-core')
  const js=await build({stdin:{contents:`
    import {createRoot} from 'react-dom/client'
    import {useNavigationStore} from '@/store/navigation-store'
    import {WebLocaleProvider} from '@/lib/web-locale'
    import {OrderReceiptPage} from '@/components/pages/order-receipt-page'
    import {OrderInvoicePage} from '@/components/pages/order-invoice-page'
    import {InvoiceManagementPage} from '@/components/pages/invoice-management-page'
    import Seller from '@/components/pages/seller-tax-invoices-page'
    const initial=new URLSearchParams(location.search).get('page')||'seller-tax-invoices'
    useNavigationStore.setState({currentPage:initial,pageParams:Object.fromEntries(new URLSearchParams(location.search))})
    function Shell(){const page=useNavigationStore(s=>s.currentPage);return <WebLocaleProvider>{page==='order-receipt'?<OrderReceiptPage/>:page==='order-invoice'?<OrderInvoicePage/>:page==='invoice-management'?<InvoiceManagementPage/>:<Seller/>}</WebLocaleProvider>}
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
      const choice=await fetch(origin+'/api/profile/language',{method:'PATCH',headers:{Authorization:'Bearer '+sellerToken,'Content-Type':'application/json'},body:JSON.stringify({language:lang})});assert.equal(choice.status,200)
      const ctx=await browser.newContext({viewport:{width,height:860}})
      const page=await ctx.newPage()
      await page.route('**/*',r=>new URL(r.request().url()).origin===pageServer.url.origin?r.continue():r.abort())
      const login=async(token:string,id:string,userType:string)=>{
        await ctx.addCookies([{name:'auth-token',value:token,url:pageServer.url.origin}])
        await page.addInitScript(({id,userType})=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{user:{id,userType},isAuthenticated:true,token:null},version:0})),{id,userType})
      }
      await login(sellerToken,'supplier-a','supplier')
      const archiveRequest=page.waitForRequest(req=>new URL(req.url()).pathname==='/api/invoices')
      await page.goto(pageServer.url.href)
      const params=new URL((await archiveRequest).url()).searchParams
      assert.equal(params.get('view'),'summary');assert.equal(params.get('sort'),'order_date')
      const l=(en:string,bn:string)=>lang==='bn'?bn:en
      const more=page.getByRole('button',{name:l('Load older statements','পুরোনো বিবরণী দেখুন')})
      await more.waitFor();assert.equal(await page.locator('li').count(),20)
      const fail=async r=>new URL(r.request().url()).searchParams.has('cursor')?r.fulfill({status:503,contentType:'application/json',body:'{}'}):r.continue()
      await page.route('**/api/invoices?**',fail);await more.focus();await page.keyboard.press('Enter')
      const retry=page.getByRole('button',{name:l('Retry','আবার চেষ্টা করুন')});await retry.waitFor();assert.equal(await page.locator('li').count(),20)
      await page.unroute('**/api/invoices?**',fail);await retry.click();await page.waitForFunction(()=>document.querySelectorAll('li').length===40)
      await more.click();await page.waitForFunction(()=>document.querySelectorAll('li').length===45)
      assert.equal(await more.count(),0)
      await page.getByRole('button',{name:l('Paid','পরিশোধিত'),exact:true}).click()
      const paid=page.locator('li').filter({hasText:'QA-001'})
      await paid.getByText(l('Order payment: Paid','অর্ডারের পরিশোধ: পরিশোধিত'),{exact:true}).waitFor()
      assert.equal((await paid.locator('dt').filter({hasText:l('Released from escrow','এসক্রো থেকে ছাড়া হয়েছে')}).locator('xpath=following-sibling::dd[1]').textContent())?.trim(),l('৳0.00','৳০.০০'))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await paid.getByRole('button',{name:l('Open statement','বিবরণী খুলুন')}).click()
      await page.locator('[data-commercial-statement-print]').waitFor()
      assert((await page.locator('[data-commercial-statement-print]').innerText()).includes('goods-A'));assert(!(await page.locator('[data-commercial-statement-print]').innerText()).includes('goods-B'))
      const supplierFunds=await page.locator('[data-statement-funds]').innerText()
      assert(supplierFunds.includes('Released from escrow to this supplier'));assert(!supplierFunds.includes('Successful receipts on record'))
      assert((await page.locator('[data-statement-freight]').innerText()).includes('Separate freight is excluded from this charge for 1 shipment'))
      const line=page.locator('[data-statement-line]')
      assert.equal(await line.count(),1);assert((await line.innerText()).includes('Option SKU: A-INDIGO'));assert((await line.innerText()).includes('1 × bundle (12 pcs)'));assert(!(await line.innerText()).includes('OPT-TODAY'))
      assert(new URL(page.url()).searchParams.get('statementScope')==='supplier')
      await page.goto(pageServer.url.origin+'/?page=invoice-management')
      const purchase=page.locator('[data-statement-order="QA-BUY-OTHER"]:visible')
      await purchase.waitFor()
      await page.locator('[data-statement-order="QA-046"]:visible').waitFor()
      assert(!(await page.locator('body').innerText()).includes('Order #QA-045'))
      const filter=page.locator('[data-purchase-statement-filters]')
      await filter.locator('[data-statement-from]').fill('2025-05-01')
      assert(await filter.locator('[data-statement-filter-apply]').isDisabled())
      await filter.locator('[data-statement-to]').fill('2025-05-01')
      await filter.locator('[data-statement-number]').fill('BUY-OTHER')
      const filtered=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/invoices'&&u.searchParams.get('scope')==='purchases'&&u.searchParams.get('orderNumber')==='BUY-OTHER'&&u.searchParams.get('period')==='custom'})
      await filter.locator('[data-statement-filter-apply]').click();const response=await filtered;assert.equal(response.status(),200);assert.equal((await response.json()).meta.totalMatching,1)
      await page.waitForFunction(()=>!document.querySelector('[data-statement-order="QA-046"]'))
      assert(await page.locator('[data-matching-statements]').innerText()===l('Matching purchases: 1','মিল পাওয়া কেনাকাটা: ১'))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await purchase.getByRole('button',{name:'View statement'}).click()
      const ownDialog=page.getByRole('dialog');await ownDialog.locator('[data-statement-line]').first().waitFor()
      const ownCopy=await ownDialog.innerText()
      assert(ownCopy.includes('Order date (Dhaka):') && !ownCopy.includes('Issued:'))
      assert(ownCopy.includes('1.25 × kg') && ownCopy.includes('৳25.00') && !(ownCopy.includes('A-INDIGO')))
      console.log('PASS dual-role wholesaler '+width+': two real purchases including the separately owned 1.25 kg procurement; no seller-only sales in the management archive.')
      await ctx.close()
      console.log('PASS Chromium '+width+' '+lang+': keyboard pagination, recoverable network interruption, oldest real record, whole-order vs escrow, exact scoped printable statement.')
    }
    const ctx=await browser.newContext({viewport:{width:390,height:820}})
    await ctx.addCookies([{name:'auth-token',value:buyerToken,url:pageServer.url.origin}])
    const p=await ctx.newPage()
    await p.addInitScript(()=>localStorage.setItem('b2b-auth-storage',JSON.stringify({state:{user:{id:'buyer',userType:'buyer'},isAuthenticated:true,token:null},version:0})))
    await p.route('**/*',r=>new URL(r.request().url()).origin===pageServer.url.origin?r.continue():r.abort())
    await p.goto(pageServer.url.origin+'/?page=invoice-management')
    const more=p.getByRole('button',{name:'Load older statements'})
    await more.click();await p.getByText('Order #QA-006',{exact:true}).first().waitFor()
    await more.click();await p.getByText('Order #QA-001',{exact:true}).first().waitFor()
    const unpaid=p.getByRole('button',{name:'Unpaid',exact:true});await unpaid.click();await more.waitFor()
    assert(!(await p.locator('body').innerText()).includes('Order #QA-001'))
    // Open a fresh full book to verify the real dialog rather than a duplicated mock card.
    await p.getByRole('button',{name:'All Invoices'}).click();await p.getByRole('button',{name:'View statement'}).first().click()
    const dialog=p.getByRole('dialog')
    await dialog.locator('[data-statement-line]').first().waitFor()
    const dialogText=await dialog.innerText()
    assert(dialogText.includes('1 × bundle (12 pcs)'));assert(dialogText.includes('Option SKU: A-INDIGO'));assert(dialogText.includes('1.25 × kg'))
    for (const [id,kind] of [['QA-001','captured'],['QA-003','legacy'],['QA-004','old snapshot']]){
      await p.goto(pageServer.url.origin+'/?page=order-receipt&orderId='+id)
      await p.locator('[data-statement-line]').first().waitFor()
      const sheet=p.locator('[data-commercial-statement-print]'),copy=await sheet.innerText()
      const funds=await sheet.locator('[data-statement-funds]').innerText(),freight=await sheet.locator('[data-statement-freight]').innerText()
      if(kind==='captured'){assert(funds.includes('Do not pay again based on this statement'));assert(!funds.includes('Balance against recorded charge'));assert(freight.includes('1 shipment has freight recorded in this charge'));assert(freight.includes('Separate freight is excluded from this charge for 1 shipment'))}
      if(kind==='legacy'){assert(funds.includes('৳10.00')&&funds.includes('৳32.25'));assert(!funds.includes('৳4.00'));assert(freight.includes('৳5.00')&&freight.includes('Separate freight is excluded'));assert(!(await p.locator('body').innerText()).includes('Payment not confirmed as received'))}
      if(kind==='captured'){assert(copy.includes('1 × bundle (12 pcs)'));assert(copy.includes('1.25 × kg'));assert(copy.includes('Option SKU: A-INDIGO'));assert(!copy.includes('OPT-TODAY'))}
      else if(kind==='legacy'){assert(copy.includes('Original item identity not verified'));assert(copy.includes('Original purchase unit or pack not verified'));assert(!copy.includes('24 pcs'));assert(!copy.includes('OPT-TODAY'))}
      else{assert(copy.includes('Recorded SKU: A-INDIGO'));assert(copy.includes('Original purchase unit or pack not verified'));assert(!copy.includes('24 pcs'))}
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    await ctx.close()
    console.log('PASS Chromium 390: buyer archive paging/filter, actual preview and printable receipt show original pack/weight, and unknown historical records do not borrow today’s SKU.')
  }finally{await browser.close();pageServer.stop()}
}
