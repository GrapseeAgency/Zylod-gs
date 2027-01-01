"""Bilingual verified and unapproved seller paths; synthetic local origin only."""
import os,re,json,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
def snap():return tuple(sql.execute('select count(*) from '+t).fetchone()[0] for t in ['orders','subOrders','cartItems','products','payments','wallets'])+(sql.execute('select count(*) from notifications where isRead=1').fetchone()[0],)
before=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en'
  def ctx(who,role):
   c=b.new_context(viewport={'width':w,'height':850});c.add_cookies([{'name':'auth-token','value':a[who],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':who,'userType':role},'isAuthenticated':True,'token':a[who]}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')');c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());return c
  c=ctx('merchant','supplier');p=c.new_page();p.set_default_timeout(30000);p.goto(base+'/?page=seller-dashboard',wait_until='domcontentloaded');v=p.locator('[data-approved-seller]');expect(v).to_contain_text('২০.৭৫' if bn else '20.75');expect(v).to_contain_text('সুতা আড়ত')
  v.locator('[data-read-seller-notices]').click();r=v.locator('[data-seller-register=notices]');target=r.locator('[data-seller-register-id="sn-01"]')
  for _ in range(7):
   if target.count():break
   r.locator('[data-seller-register-more]').wait_for();n=r.locator('[data-seller-register-id]').count();r.locator('[data-seller-register-more]').click();p.wait_for_function('(n)=>document.querySelectorAll("[data-seller-register-id]").length>n',arg=n)
  target.click();expect(v.locator('[data-seller-register-detail=sn-01]')).to_contain_text('CONSOLE-TIED-ORDERS');expect(v).not_to_contain_text('Synthetic personal inbox');v.locator('[data-read-seller-alerts]').click();r=v.locator('[data-seller-register=alerts]');r.locator('[data-seller-register-id=blue]').click();expect(r.locator('[data-seller-register-detail=blue]')).to_contain_text('২০' if bn else '20')
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');c.close()
  c=ctx('new-merchant' if bn else 'owner','supplier' if bn else 'buyer');p=c.new_page();requests=[];p.on('request',lambda r:requests.append(urlsplit(r.url).path));p.goto(base+'/?page=seller-dashboard',wait_until='domcontentloaded');expect(p.locator('[data-seller-gate]')).to_have_attribute('data-seller-gate','profile' if bn else 'role');assert '/api/supplier/dashboard' not in requests;assert snap()==before;c.close();print('PASS',w,lang,'verified seller Dhaka booking, deep exact alerts and shipment notices, unverified or buyer gated before commercial loads; no writes.',flush=True)
 b.close()
