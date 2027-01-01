# Actual app routes. Synthetic data and loopback only; no order or cart operations.
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
import os,json,re,sqlite3
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
snap=lambda:[sql.execute('select * from '+t+' order by id').fetchall() for t in ['orders','subOrders','carts','cartItems','payments','savedForLater','wallets','products']]
before=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for i,w in enumerate([320,360,768,1440]):
  lang='bn' if w in [320,768] else 'en';bn=lang=='bn';c=b.new_context(viewport={'width':w,'height':820});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'owner','userType':'buyer'},'token':a['owner'],'isAuthenticated':True}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=c.new_page();posts=[];rec=[];ref='wish-deep-0'+str(i+1)
  p.on('request',lambda r: (posts.append(r.headers.get('idempotency-key')) if r.method=='POST' else rec.append(r.headers.get('idempotency-key'))) if '/api/buyer/saved-register/remove' in r.url else None)
  if w in [320,1440]:p.add_init_script("""(()=>{const send=window.fetch.bind(window);window.fetch=async function(input,init){const r=await send(input,init);if(init?.method==='POST'&&new URL(input,location.href).pathname==='/api/buyer/saved-register/remove'&&r.status===201){window.__removalLanded=true;throw new TypeError('synthetic lost receipt')}return r}})()""")
  p.goto(base+'/?page='+('favorite-products' if w<=360 else 'favorites'),wait_until='domcontentloaded');s=p.locator('[data-favorite-register="products"]')
  expect(s.get_by_role('heading',level=1)).to_contain_text('প্রিয় পণ্য' if bn else 'Favorite products');expect(s.locator('[data-favorite-row="wish-retired"]')).to_contain_text('আর প্রকাশিত নেই' if bn else 'No longer published')
  expect(s.locator('[data-favorite-row="wish-draft"]')).not_to_contain_text('Fixture draft')
  expect(s.locator('[data-favorite-row="wish-foreign"]')).to_contain_text('বর্তমান টাকার দর নেই' if bn else 'No current BDT quote')
  row=s.locator('[data-favorite-row="'+ref+'"]')
  for _ in range(5):
   if row.count():break
   more=s.locator('[data-shelf-more]');n=s.locator('[data-favorite-row]').count();more.click();p.wait_for_function('(n)=>document.querySelectorAll("[data-favorite-row]").length>n',arg=n)
  expect(row).to_be_visible();row.locator('[data-shelf-review]').click();dialog=p.locator('[data-shelf-detail]');expect(dialog.locator('[data-shelf-remove]')).to_be_visible();assert not posts
  assert sql.execute('SELECT COUNT(*) FROM wishlists WHERE id=?',(ref,)).fetchone()[0]==1
  dialog.locator('[data-shelf-close]').click();assert sql.execute('SELECT COUNT(*) FROM wishlists WHERE id=?',(ref,)).fetchone()[0]==1
  # Reopen the selected record. Closing deliberately refreshes the register.
  for _ in range(5):
   if row.count():break
   more=s.locator('[data-shelf-more]');n=s.locator('[data-favorite-row]').count();more.click();p.wait_for_function('(n)=>document.querySelectorAll("[data-favorite-row]").length>n',arg=n)
  row.locator('[data-shelf-review]').click();dialog.locator('[data-shelf-remove]').click()
  if w in [320,1440]:
   expect(dialog.get_by_role('alert')).to_be_visible();assert p.evaluate('window.__removalLanded===true')
   p.reload(wait_until='domcontentloaded');dialog=p.locator('[data-shelf-detail]');expect(dialog.locator('[data-shelf-recover]')).to_be_visible();dialog.locator('[data-shelf-recover]').click()
  expect(dialog).to_contain_text('সরানো হয়েছে।' if bn else 'Removal recorded.')
  assert len(posts)==1 and posts[0];assert len(rec)==(1 if w in [320,1440] else 0)
  assert sql.execute('SELECT COUNT(*) FROM wishlists WHERE id=?',(ref,)).fetchone()[0]==0
  dialog.locator('[data-shelf-close]').click()
  p.goto(base+'/?page=favorite-categories',wait_until='domcontentloaded');cs=p.locator('[data-favorite-register="categories"]');expect(cs.locator('[data-favorite-row="follow-woven"]')).to_contain_text('তাঁত');expect(cs.locator('[data-favorite-row="follow-closed"]')).not_to_contain_text('Unpublished category name')
  current=sql.execute("select notifyOnNew from followedCategories where id='follow-woven'").fetchone()[0]
  cs.locator('[data-favorite-row="follow-woven"] [data-shelf-review]').click();settings=p.locator('[data-category-notice-choice]');settings.locator('[data-review-category-choice]').click();assert sql.execute("select notifyOnNew from followedCategories where id='follow-woven'").fetchone()[0]==current
  settings.locator('[data-file-category-choice]').click();expect(settings.locator('[data-category-choice-receipt]')).to_be_visible();assert sql.execute("select notifyOnNew from followedCategories where id='follow-woven'").fetchone()[0]==1-current
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert snap()==before;c.close();print('PASS',w,lang,'real deep product and distinct category register, reviewed exact removal once, no cart/order changes.',flush=True)
 b.close()
