"""Local synthetic shops only; share is intercepted in the browser, no external sharing."""
import json,re,os,sqlite3
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
actors=json.loads((db.parent/'actors.json').read_text());ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);sid=ro.execute("select id from supplierProfiles where userId='merchant'").fetchone()[0];snap=lambda:tuple(ro.execute('select count(*) from '+t).fetchone()[0] for t in ('supplierProfiles','wishlists','cartItems','orders','payments','wallets'));before=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en'
  def ctx(owner=False):
   c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+');Object.defineProperty(navigator,"share",{value:async o=>{window.syntheticShare=o}})')
   if owner:c.add_cookies([{'url':base,'name':'auth-token','value':actors['merchant']}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':actors['merchant']}}))+')')
   return c
  c=ctx(True);p=c.new_page();p.set_default_timeout(30000);p.goto(base+'/?page=seller-storefront',wait_until='domcontentloaded');scope=p.locator('[data-rendered-store]');expect(scope).to_have_attribute('data-rendered-store',sid);scope.locator('[data-share-public-store]').click();p.wait_for_function('()=>!!window.syntheticShare');link=p.evaluate('window.syntheticShare.url');u=urlsplit(link);assert u.netloc==urlsplit(base).netloc and u.path=='/' and not u.fragment and parse_qs(u.query)=={'page':['seller-storefront'],'supplierId':[sid]};c.close()
  c=ctx();p=c.new_page();p.set_default_timeout(30000);p.goto(link,wait_until='domcontentloaded');v=p.locator('[data-rendered-store]');expect(v).to_have_attribute('data-rendered-store',sid);expect(v).to_contain_text('সুতা আড়ত');expect(v).not_to_contain_text('DO NOT SHOW');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  p.goto(base+'/?page=seller-storefront&supplierId=merchant',wait_until='domcontentloaded');expect(v).to_have_attribute('data-rendered-store','merchant');expect(v).to_contain_text('Second independently registered shop');expect(v).not_to_contain_text('সুতা আড়ত')
  with p.expect_response(lambda r:r.status==404 and urlsplit(r.url).path=='/api/supplier/storefront'):p.goto(base+'/?page=seller-storefront&supplierId=closed',wait_until='domcontentloaded')
  expect(v).to_have_attribute('data-rendered-store','');expect(v.locator('[data-share-public-store]')).to_be_disabled();expect(v).not_to_contain_text('Second independently registered shop');assert snap()==before;c.close();print('PASS',w,lang,'own store shares canonical public URL only, guest opens exact intended shop despite account/profile collision, withdrawn store has no stale actions; no external share or commerce writes.',flush=True)
 b.close()
