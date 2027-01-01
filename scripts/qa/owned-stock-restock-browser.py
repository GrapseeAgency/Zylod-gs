"""Disposable approved seller and actual Next server (no live inventory)."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1' and (db.parent/'stock-136.json').is_file()
tok=json.loads((db.parent/'actors.json').read_text())['merchant'];ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
count=lambda:ro.execute("select count(*) from auditLogs where action='stock_restock_recorded'").fetchone()[0]
stocks=lambda:tuple(ro.execute("select stockQuantity from productVariants where id=?",(i,)).fetchone()[0] for i in ('indigo','navy'))
other=lambda:tuple(ro.execute('select count(*) from '+t).fetchone()[0] for t in ('orders','payments','wallets','orderItems','warehouseSkuLocationStocks'))
expect.set_options(timeout=45000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en';c=b.new_context(viewport={'width':w,'height':820});c.route('**/*',lambda z:z.continue_() if urlsplit(z.request.url).netloc==urlsplit(base).netloc and urlsplit(z.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in z.request.url else z.abort());c.add_cookies([{'url':base,'name':'auth-token','value':tok}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':tok}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname.endsWith('/restock/file')&&r.ok){await r.arrayBuffer();throw Error('Synthetic lost acknowledgement')}return r}})()""")
  assert c.request.patch(base+'/api/profile/language',data={'language':lang}).ok;p=c.new_page();net=[];p.on('request',lambda q:net.append((q.method,urlsplit(q.url).path)));p.goto(base+'/?page='+('inventory-restock' if w in (320,1440) else 'inventory-management'),wait_until='domcontentloaded')
  ui=p.locator('[data-owned-stock]');field=ui.locator('[data-stock-query]');field.fill('নীল_%_A');field.press('Enter');expect(ui.locator('[data-stock-total="1"]')).to_be_visible()
  sku=ui.locator('[data-stock-option="indigo"]');sku.click();d=ui.locator('[data-exact-stock="blue"]');expect(d).to_contain_text('আগের হিসাব' if bn else 'previous counts')
  before=stocks();n=count();baseline=other();msg='Fixture unpacking '+str(w);d.locator('[data-restock-reason]').fill(msg);d.locator('[data-restock-quantity]').fill('১.২৫' if bn else '1.25');d.locator('[data-preview-restock]').click();rev=d.locator('[data-restock-review]');expect(rev).to_contain_text(msg);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');rev.locator('[data-cancel-restock]').click();assert stocks()==before and count()==n
  d.locator('[data-preview-restock]').click();expect(rev).to_be_visible()
  with p.expect_response(lambda r:urlsplit(r.url).path.endswith('/restock/file') and r.request.method=='POST') as f:rev.locator('[data-file-restock]').click()
  assert f.value.status==201,f.value.text();expect(ui.locator('[data-read-restock-original]')).to_be_enabled();p.reload(wait_until='domcontentloaded');ui.locator('[data-read-restock-original]').click();expect(ui.locator('[data-restock-original="blue"]')).to_contain_text(msg)
  assert net.count(('POST','/api/supplier/inventory/restock/file'))==1 and net.count(('GET','/api/supplier/inventory/restock/receipt'))==1
  assert stocks()==(before[0]+1.25,before[1]) and count()==n+1 and other()==baseline;c.close();print('PASS',w,lang,'exact option, stale warehouse distinction, review cancellation and original-only cold restock recovery; neighboring variant, historical order, payment and warehouse declarations unchanged.',flush=True)
 b.close()
