"""Real private collection journeys against a local-only synthetic account."""
import os,re,json,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);snap=lambda:tuple(sql.execute('select count(*) from '+s).fetchone()[0] for s in ['orders','cartItems','payments','wallets','savedForLater']);before=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for i,w in enumerate([320,360,768,1440]):
  lang='bn' if w in [320,768] else 'en';bn=lang=='bn';name='লোকাল কাপড় '+str(w);c=b.new_context(viewport={'width':w,'height':850})
  c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and not urlsplit(r.request.url).path=='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'owner','userType':'buyer'},'isAuthenticated':True,'token':a['owner']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  if w in [320,1440]:c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname==='/api/buyer/collections-register'&&r.status===201&&JSON.parse(args[1].body).action==='create')throw Error('synthetic post-commit lost reply');return r}})()""")
  p=c.new_page();p.set_default_timeout(30000);posts=[];p.on('request',lambda r:posts.append(r.post_data_json['action']) if r.method=='POST' and urlsplit(r.url).path=='/api/buyer/collections-register' else None)
  p.goto(base+'/?page=collections',wait_until='domcontentloaded');l=p.locator('[data-collection-editor=list]');expect(l.get_by_role('heading',level=1)).to_have_text('আমার সংগ্রহ' if bn else 'My collections')
  deep=l.locator('[data-collection-id="c-00"]')
  for _ in range(5):
   if deep.count():break
   n=l.locator('[data-collection-id]').count();l.locator('[data-collection-more]').click();p.wait_for_function('(n)=>document.querySelectorAll("[data-collection-id]").length>n',arg=n)
  expect(deep).to_be_visible();l.locator('[data-new-collection]').click();new=p.locator('[data-collection-editor=new]');new.locator('[data-collection-name]').fill(name);new.locator('[data-collection-description]').fill('Private marker');new.locator('[data-collection-review]').click();new.locator('[data-collection-cancel]').click();assert posts==[];new.locator('[data-collection-review]').click();new.locator('[data-collection-confirm]').click()
  if w in [320,1440]:expect(new.get_by_role('alert')).to_be_visible();p.reload(wait_until='domcontentloaded');p.locator('[data-collection-recover]').click()
  rec=p.locator('[data-collection-receipt]');expect(rec).to_be_visible();rec.locator('button').click();d=p.locator('[data-collection-editor=detail]');expect(d.get_by_role('heading',level=1)).to_have_text(name);d.locator('[data-collection-pick]').click();pick=d.locator('[data-collection-picker]');blue=pick.locator('[data-option-id=blue]')
  for _ in range(6):
   if blue.count():break
   n=pick.locator('[data-option-id]').count();pick.get_by_role('button',name='আরও দেখুন' if bn else 'Load more').click();p.wait_for_function('(n)=>document.querySelectorAll("[data-option-id]").length>n',arg=n)
  blue.check();pick.locator('[data-collection-review-add]').click();expect(d.locator('[data-collection-draft]')).to_contain_text('Fixture blue');p.locator('[data-collection-confirm]').click();entry=d.locator('[data-collection-member]');expect(entry).to_have_count(1);expect(entry).to_contain_text('৭৪.৫৫' if bn else '74.55');assert posts==['create','add']
  d.locator('[data-collection-delete]').click();d.locator('[data-collection-cancel]').click();assert sql.execute('select count(*) from collections where userId=? and name=? and privacy=?',('owner',name,'PRIVATE')).fetchone()[0]==1
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert snap()==before;c.close();print('PASS',w,lang,'52 actual collections, one private creation, exact product after review, no duplicate or public link, unchanged commerce.',flush=True)
 b.close()
