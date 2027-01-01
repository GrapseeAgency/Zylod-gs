"""Real application UI. Write only in the dedicated four-shipment SQLite fixture."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1' and (db.parent/'fulfill-ui.json').is_file()
tok=json.loads((db.parent/'actors.json').read_text())['merchant'];ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
one=lambda sql,b=():ro.execute(sql,b).fetchone()[0]
expect.set_options(timeout=35000)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en';sid='ui-shipment-'+str(w);oid='ui-order-'+str(w);pack='নীল-১২-'+str(w);state=lambda:one('select status from subOrders where id=?',(sid,));old=one("select stockQuantity from productVariants where id='indigo'");navy=one("select stockQuantity from productVariants where id='navy'");assert state()=='pending'
  ctx=browser.new_context(viewport={'width':w,'height':820});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':tok}]);ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':tok}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  ctx.add_init_script(r"""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(/\/fulfillment\/(milestone|cancel)\/file$/.test(new URL(r.url).pathname)&&r.ok){await r.arrayBuffer();throw Error('Synthetic lost acknowledgement')}return r}})()""")
  assert ctx.request.patch(base+'/api/profile/language',data={'language':lang}).ok
  p=ctx.new_page();events=[];p.on('request',lambda r:events.append((r.method,urlsplit(r.url).path)))
  go=lambda page:p.goto(base+'/?page='+page+'&orderId='+oid+'&subOrderId='+sid,wait_until='domcontentloaded')
  for mode,page,target in [('milestone','seller-order-fulfillment','confirmed'),('cancel','seller-order-cancellation','cancelled')]:
   prev=state();go(page);panel=p.locator('[data-ship-action="'+mode+'"]');note='সঠিক গুদামের নথি '+str(w)+' '+mode if bn else 'Actual synthetic warehouse record '+str(w)+' '+mode
   panel.locator('[data-ship-note]').fill(note);panel.locator('[data-ship-preview]').click();v=panel.locator('[data-ship-review]');expect(v).to_contain_text(pack);expect(v).to_contain_text(note);assert state()==prev;assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   v.locator('[data-ship-back]').click();assert state()==prev;panel.locator('[data-ship-preview]').click();expect(v).to_be_visible()
   with p.expect_response(lambda r:urlsplit(r.url).path.endswith('/'+mode+'/file') and r.request.method=='POST') as sent:v.locator('[data-ship-file]').click()
   assert sent.value.status==201;expect(panel.locator('[data-ship-recovery] button')).to_be_enabled();assert state()==target;assert note not in p.evaluate('JSON.stringify(Object.entries(sessionStorage))')
   p.reload(wait_until='domcontentloaded');panel.locator('[data-ship-recovery] button').click();receipt=panel.locator('[data-ship-original="'+sid+'"]');expect(receipt).to_contain_text(note)
   assert events.count(('POST','/api/supplier/fulfillment/'+mode+'/file'))==1 and events.count(('GET','/api/supplier/fulfillment/'+mode+'/receipt'))==1
   assert one("select stockQuantity from productVariants where id='indigo'")==old+(1.5 if mode=='cancel' else 0)
  assert one("select stockQuantity from productVariants where id='navy'")==navy;assert one('select totalAmount from orders where id=?',(oid,))==0;assert one('select status from payments where orderId=?',(oid,))=='failed';assert one('select count(*) from refunds')==0 and one('select count(*) from walletTransactions')==0
  go('seller-order-disputes');expect(p.locator('[data-case-count]')).to_be_visible();assert p.locator('[data-ship-case]').count()==15;p.get_by_role('button',name='আরও দেখুন' if bn else 'Load more').click();expect(p.locator('[data-ship-case]')).to_have_count(19 if w==320 else 20);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  p.locator('[data-ship-case="ship-ticket-'+str(w)+'"]').click();expect(p.get_by_text('Shipment support '+str(w),exact=True).first).to_be_visible();go('seller-order-disputes');n=p.locator('[data-ship-case^="case-"]').first;nid=n.get_attribute('data-ship-case');title=one('select title from notifications where id=?',(nid,));n.click();expect(p.get_by_text(title,exact=True).first).to_be_visible()
  assert not any('/api/complaints/' in path for _,path in events)
  ctx.close();print('PASS',w,lang,'exact 12-pack picking, two separate reviewed originals after lost responses, one COD closure, correct option restored once, seller case pagination and actual ticket / private inbox handoffs; no buyer evidence, refund, wallet or sibling write',flush=True)
 browser.close()
