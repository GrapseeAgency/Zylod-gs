"""Four real browser widths, private synthetic search rows and independent public catalog."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)):raise ValueError('Disposable fixture only')
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
snapshot=lambda: tuple(sql.execute('SELECT COUNT(*) FROM '+t).fetchone()[0] for t in ['orders','payments','cartItems','walletTransactions','popularSearches'])+tuple(sql.execute('select query,searchCount from popularSearches order by id'))
before=snapshot();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for i,w in enumerate([320,360,768,1440]):
  lang='bn' if w in (320,768) else 'en';bn=lang=='bn';ref=sql.execute("select id from searchHistory where userId='owner' and id like 'archived-%' order by id limit 1 offset 2").fetchone()[0]
  c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'owner','userType':'buyer'},'isAuthenticated':True,'token':a['owner']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  if w in [320,1440]:c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname==='/api/buyer/history-review'&&r.status===201){window.landed=true;throw Error('test lost original acknowledgment')}return r}})()""")
  p=c.new_page();p.set_default_timeout(30000);posts=[];p.on('request',lambda r:posts.append(r.headers.get('idempotency-key')) if r.method=='POST' and urlsplit(r.url).path=='/api/buyer/history-review' else None)
  p.goto(base+'/?page='+('recently-searched' if w==768 else 'search-history'),wait_until='domcontentloaded');s=p.locator('[data-private-search]');expect(s.get_by_role('heading',level=1)).to_contain_text('অনুসন্ধানের ইতিহাস' if bn else 'Search history')
  row=s.locator('[data-history-row="'+ref+'"]')
  for _ in range(5):
   if row.count():break
   n=s.locator('[data-history-row]').count();s.locator('[data-history-more]').click();p.wait_for_function('(n)=>document.querySelectorAll("[data-history-row]").length>n',arg=n)
  row.locator('[data-open-history]').click();d=p.locator('[data-history-dialog]');expect(d.locator('[data-history-review-count]')).to_contain_text('১' if bn else '1');d.locator('[data-history-close]').click();assert not posts
  row.locator('[data-open-history]').click();d.locator('[data-history-confirm]').click()
  if w in [320,1440]:
   expect(d.get_by_role('alert')).to_be_visible();assert p.evaluate('window.landed===true');p.reload(wait_until='domcontentloaded');d.locator('[data-history-recover]').click()
  expect(d.locator('[data-history-receipt]')).to_contain_text('১' if bn else '1');assert len(posts)==1 and posts[0]
  assert sql.execute('select count(*) from searchHistory where id=?',(ref,)).fetchone()[0]==0
  d.locator('[data-history-close]').click();s.locator('[data-history-all]').click();expect(d.locator('[data-history-review-count]')).to_be_visible();d.locator('[data-history-close]').click();assert len(posts)==1
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  p.goto(base+'/?page=popular-searches',wait_until='domcontentloaded');cat=p.locator('[data-public-discovery]');expect(cat.locator('[data-public-category="woven"]')).to_have_text('তাঁত');expect(cat).not_to_contain_text('private-synthetic-transcript');cat.locator('[data-public-category="woven"]').click();p.wait_for_url('**category=woven**')
  assert snapshot()==before;c.close();print('PASS',w,lang,'deep typed history selection, cancel, exactly one explicit deletion, cold original recovery where injected, public category destination, unchanged commerce.',flush=True)
 b.close()
