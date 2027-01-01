# Production UI with two synthetic accounts and an actual preserved historical line.
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
import os,json,re,sqlite3
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-credit-disclosure-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
snap=lambda:[sql.execute('select * from '+t+' order by id').fetchall() for t in ['orders','creditLines','wallets','walletTransactions','supportTickets']]
before=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in [320,360,768,1440]:
  who='old-owner' if w<=360 else 'new-owner';lang='bn' if w in [320,768] else 'en';c=b.new_context(viewport={'width':w,'height':820});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a[who],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':who,'userType':'buyer'},'token':a[who],'isAuthenticated':True}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=c.new_page();writes=[];p.on('request',lambda req:writes.append(req.url) if req.method!='GET' and ('/api/credits/' in req.url or '/api/tickets' in req.url) else None)
  for k in ['score','limit']:
   p.goto(base+'/?page=credit-'+k,wait_until='domcontentloaded');cap=p.locator('[data-credit-capability="'+k+'"]');expect(cap).to_have_attribute('data-credit-state','unavailable')
   expect(cap).to_contain_text('অনুপলব্ধ' if lang=='bn' else 'Unavailable');cap.locator('[data-credit-source]').click();expect(cap.locator('[data-credit-view]')).to_have_attribute('data-credit-view','source')
   assert '97543' not in cap.inner_text() and '97,543' not in cap.inner_text()
   cap.get_by_role('button',name='ফিরে যান' if lang=='bn' else 'Back',exact=True).click();cap.locator('[data-credit-terms]').click();expect(cap.locator('[data-credit-view]')).to_have_attribute('data-credit-view','terms')
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  cap.locator('[data-credit-help]').click();p.wait_for_url('**/*page=help-center*');assert not writes
  if w in [360,768]:
   p.route('**/api/credits/limit',lambda r:r.fulfill(status=503,content_type='application/json',body='{"error":"temporary service interruption"}'))
   p.goto(base+'/?page=credit-limit',wait_until='domcontentloaded');expect(p.locator('[data-credit-capability]')).to_have_attribute('data-credit-state','could-not-confirm');p.unroute('**/api/credits/limit')
   p.get_by_role('button',name='আবার চেষ্টা করুন' if lang=='bn' else 'Try again').click();expect(p.locator('[data-credit-capability]')).to_have_attribute('data-credit-state','unavailable')
  assert snap()==before;c.close();print('PASS',w,lang,'both actual disclosures, help navigation and protected records.',flush=True)
 c=b.new_context();c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' else r.abort());p=c.new_page();p.goto(base+'/?page=credit-score');expect(p.locator('[data-credit-capability]')).to_have_attribute('data-credit-state','sign-in');assert snap()==before;b.close()
