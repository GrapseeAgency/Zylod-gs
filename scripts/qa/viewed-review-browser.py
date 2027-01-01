"""Four local-only viewed-history journeys, including a lost removal confirmation and cold read."""
import os,re,json,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());seed=sqlite3.connect(str(db))
for i,w in enumerate([320,360,768,1440]):
 seed.execute('insert into browsingHistory (id,buyerId,productId,viewedAt) values (?,?,?,?)',('view-browser-'+str(w),'owner','deep-'+str(10+i),1799900000000+i))
seed.commit();seed.close();sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);snap=lambda:tuple(sql.execute('SELECT COUNT(*) FROM '+t).fetchone()[0] for t in ['orders','cartItems','payments','wishlists','wallets','popularSearches']);before=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in [320,360,768,1440]:
  ref='view-browser-'+str(w);lang='bn' if w in (320,768) else 'en';bn=lang=='bn';c=b.new_context(viewport={'width':w,'height':850})
  c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'owner','userType':'buyer'},'isAuthenticated':True,'token':a['owner']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  if w in (320,1440):c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname==='/api/buyer/history-review'&&r.status===201)throw Error('synthetic lost post-commit reply');return r}})()""")
  p=c.new_page();p.set_default_timeout(30000);writes=[];p.on('request',lambda r:writes.append(r.method) if urlsplit(r.url).path in ['/api/buyer/history-review','/api/products/recently-viewed'] and r.method not in ['GET','HEAD'] else None)
  p.goto(base+'/?page=recently-viewed',wait_until='domcontentloaded');target=p.locator('[data-viewed-id="'+ref+'"]');target.click();d=p.locator('[data-viewed-review]');expect(d.locator('[data-viewed-confirm]')).to_be_visible();d.locator('[data-viewed-close]').click();assert not writes
  target.click();d.locator('[data-viewed-confirm]').click()
  if w in (320,1440):expect(d.get_by_role('alert')).to_be_visible();p.reload(wait_until='domcontentloaded');p.locator('[data-viewed-recover]').click()
  expect(d.locator('[data-viewed-original]')).to_contain_text('১' if bn else '1');assert writes==['POST'];d.locator('[data-viewed-close]').click();expect(p.locator('[data-viewed-id="'+ref+'"]')).to_have_count(0)
  p.locator('[data-viewed-open-all]').click();expect(d.locator('[data-viewed-confirm]')).to_be_visible();d.locator('[data-viewed-close]').click();assert writes==['POST'];assert snap()==before
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');c.close();print('PASS',w,lang,'reviewed exact viewed-row removal, cancel all, cold original, passive membership lookup and no commerce changes.',flush=True)
 b.close()
