"""Disposable supplier publication register and original recovery; no production URL or seller data."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1' and (db.parent/'listing-visibility.json').is_file()
tok=json.loads((db.parent/'actors.json').read_text())['merchant'];ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
row=lambda:ro.execute("select isActive,isApproved,stockQuantity from products where id='state-01'").fetchone()
hist=lambda:ro.execute("select id,quantity,unitPrice,totalPrice from orderItems where productId='state-01' order by id").fetchall()
n=lambda:ro.execute("select count(*) from auditLogs where action='product_visibility_changed' and entityId='state-01'").fetchone()[0]
expect.set_options(timeout=45000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'],args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in (320,360,768,1440):
  lang='bn' if w in (320,768) else 'en';c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda z:z.continue_() if urlsplit(z.request.url).netloc==urlsplit(base).netloc and urlsplit(z.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in z.request.url else z.abort());c.add_cookies([{'url':base,'name':'auth-token','value':tok}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':tok}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname.endsWith('/visibility/file')&&r.ok)throw Error('Disposable lost acknowledgement');return r}})()""")
  assert c.request.patch(base+'/api/profile/language',data={'language':lang}).ok
  p=c.new_page();net=[];p.on('request',lambda q:net.append((q.method,urlsplit(q.url).path)));p.goto(base+'/?page=product-listings-manager',wait_until='domcontentloaded');panel=p.locator('[data-publication-register]');panel.locator('[data-open-publications]').click();q=panel.locator('[data-publication-query]');q.fill('BN_%_LEAF');q.press('Enter');panel.locator('[data-publication-state]').select_option('rejected');expect(panel.locator('[data-publication-total="1"]')).to_be_visible()
  panel.locator('[data-publication-row="state-01"]').click();detail=panel.locator('[data-publication-detail="state-01"]');expect(detail).to_contain_text('Fix the listing description')
  before,n0,lines=row(),n(),hist();assert before[1]==0 and len(lines)==1
  detail.locator('[data-review-listing-visibility]').click();view=panel.locator('[data-confirm-listing-visibility]');expect(view).to_contain_text('পূর্বের অর্ডার' if lang=='bn' else 'Historical order lines');view.locator('[data-cancel-listing-visibility]').click();assert row()==before and n()==n0
  detail.locator('[data-review-listing-visibility]').click();expect(view).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  with p.expect_response(lambda r:urlsplit(r.url).path.endswith('/visibility/file') and r.request.method=='POST') as resp:view.locator('[data-file-listing-visibility]').click()
  assert resp.value.status==201,resp.value.text();expect(panel.locator('[data-read-visibility-original]')).to_be_enabled();p.reload(wait_until='domcontentloaded');panel.locator('[data-read-visibility-original]').click();expect(panel.locator('[data-visibility-original="state-01"]')).to_be_visible()
  assert net.count(('POST','/api/supplier/listings/visibility/file'))==1 and net.count(('GET','/api/supplier/listings/visibility/receipt'))==1
  assert row()==(int(not before[0]),0,before[2]) and n()==n0+1 and hist()==lines;c.close();print('PASS',w,lang,'literal option search + rejected source and staff reason, cancel/no change, one reviewed visibility change and cold original; historical line, stock and approval unchanged.',flush=True)
 b.close()
