"""Local-only, explicit test issuance/revocation; never send a real link."""
import os,re,json,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);snap=lambda:tuple(sql.execute('select count(*) from '+s).fetchone()[0] for s in ['orders','cartItems','wallets','payments','savedForLater']);before=snap();expect.set_options(timeout=30000)
fixture=sqlite3.connect(str(db));fixture.execute("insert into collections(id,userId,name,privacy,updatedAt) values('source-for-partner','owner','নিজের সংগ্রহ','PRIVATE',CURRENT_TIMESTAMP)");fixture.execute("insert into collectionItems(id,collectionId,productId,note) values('picked-for-partner','source-for-partner','blue','private blue source note')");fixture.commit();fixture.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for i,w in enumerate([320,360,768,1440]):
  lang='bn' if w in (320,768) else 'en';bn=lang=='bn';prices=w in (360,768);c=b.new_context(viewport={'width':w,'height':850})
  def routes(r):
   u=urlsplit(r.request.url)
   if u.netloc==urlsplit(base).netloc and u.path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url:r.continue_()
   else:r.abort()
  c.route('**/*',routes);c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'owner','userType':'buyer'},'isAuthenticated':True,'token':a['owner']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  if w in (320,1440):c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname==='/api/buyer/partner-sheets'&&r.status===201&&JSON.parse(args[1].body).intent.action==='issue')throw Error('synthetic lost acknowledgment');return r}})()""")
  p=c.new_page();p.set_default_timeout(30000);posts=[];p.on('request',lambda r:posts.append(r.post_data_json['intent']['action']) if r.method=='POST' and urlsplit(r.url).path=='/api/buyer/partner-sheets' else None)
  if w in (360,768):
   p.goto(base+'/?page=collection-detail&collectionId=source-for-partner',wait_until='domcontentloaded');p.locator('[data-collection-share]').click()
  else:p.goto(base+'/?page=shared-wishlist',wait_until='domcontentloaded')
  view=p.locator('[data-partner-manager]');expect(view.get_by_role('heading',level=1)).to_have_text('অংশীদারের পণ্যের তালিকা' if bn else 'Partner product sheets')
  target=view.locator('[data-partner-row="'+('picked-for-partner' if w in (360,768) else 'wish-blue')+'"]')
  expect(view.locator('[data-partner-row]').first).to_be_visible()
  for _ in range(6):
   if target.count():break
   count=view.locator('[data-partner-row]').count();view.locator('[data-partner-more]').click();p.wait_for_function('(n)=>document.querySelectorAll("[data-partner-row]").length>n',arg=count)
  target.check();view.locator('[data-partner-days]').select_option('1');view.locator('[data-partner-prices]').set_checked(prices)
  view.locator('[data-preview-partner]').click();expect(view.locator('[data-partner-review]')).to_contain_text('Fixture blue');view.locator('[data-partner-cancel]').click();assert posts==[]
  view.locator('[data-preview-partner]').click();view.locator('[data-partner-confirm]').click()
  if w in (320,1440):expect(view.get_by_role('alert')).to_be_visible();p.reload(wait_until='domcontentloaded');view.locator('[data-partner-recover]').click()
  link=view.locator('[data-partner-open]');expect(link).to_be_visible();href=link.get_attribute('href');assert re.fullmatch(r'/\?page=shared-wishlist-detail#partner=[A-Za-z0-9_-]{43}',href);assert posts==['issue']
  guest=b.new_context(viewport={'width':w,'height':850});guest.route('**/*',routes);guest.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')');g=guest.new_page();g.set_default_timeout(30000);urls=[];g.on('request',lambda r:urls.append(r.url));g.goto(base+href,wait_until='domcontentloaded');public=g.locator('[data-partner-catalog]');r=public.locator('[data-partner-product=blue]');expect(r).to_contain_text('Fixture blue');assert not any(href.split('#partner=')[1] in u for u in urls);expect(r).not_to_contain_text('private blue');assert not g.get_by_text('Private marker').count()
  if prices:expect(r).to_contain_text('৭৭.২৫' if bn else '77.25')
  else:expect(r).not_to_contain_text('৳')
  p.reload(wait_until='domcontentloaded');grant=view.locator('[data-partner-grant]').first;grant.locator('[data-partner-read-link]').click();expect(view.locator('[data-partner-open]')).to_have_attribute('href',href);grant.locator('[data-partner-revoke]').click();view.locator('[data-partner-confirm]').click();expect(view.locator('[data-partner-receipt]')).to_contain_text('বাতিল' if bn else 'revoked');g.reload(wait_until='domcontentloaded');expect(public).to_contain_text('ব্যবহার করা যাচ্ছে না' if bn else 'unavailable');expect(public.locator('[data-partner-product]')).to_have_count(0)
  assert posts==['issue','revoke'];assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and g.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert snap()==before;guest.close();c.close();print('PASS',w,lang,'private preview/cancel, scoped grant, anonymous fragment link, chosen price visibility, exact revocation, no external delivery or commerce changes.',flush=True)
 b.close()
