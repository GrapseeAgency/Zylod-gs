"""Only isolated SQLite and localhost. User account saves, calendar bounds and cart stay unchanged."""
import json,os,sqlite3,re
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());setup=sqlite3.connect(str(db));dhaka=timezone(timedelta(hours=6));today=datetime.now(dhaka).replace(hour=0,minute=0,second=0,microsecond=0);stamp=lambda d:int(d.timestamp()*1000)
setup.execute('update browsingHistory set viewedAt=? where id=?',(stamp(today+timedelta(seconds=1)),'june14-b'));setup.execute('update browsingHistory set viewedAt=? where id=?',(stamp(today-timedelta(seconds=1)),'june14-a'));setup.commit();setup.close()
ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);snap=lambda:tuple(ro.execute('select count(*) from '+t).fetchone()[0] for t in ('browsingHistory','wishlists','savedForLater','cartItems','orders','payments','wallets'));initial=snap();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  lang='bn' if w in (320,768) else 'en';c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'owner','userType':'buyer'},'token':a['owner']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=c.new_page();p.set_default_timeout(30000);p.goto(base+'/?page=favorite-products',wait_until='domcontentloaded');v=p.locator('[data-favorite-register=products]');bar=v.locator('[data-saved-filter]');expect(bar.locator('[data-saved-category] option[value=fiber]')).to_contain_text('তন্তু');bar.locator('[data-saved-category]').select_option('fiber');expect(v.locator('[data-filter-total]')).to_have_attribute('data-filter-total','3');expect(v.locator('[data-favorite-row]')).to_have_count(3)
  bar.locator('[data-saved-query]').fill('_%_');bar.locator('[data-saved-submit]').click();expect(v.locator('[data-filter-total]')).to_have_attribute('data-filter-total','1');expect(v.locator('[data-favorite-row=fresh-blue-membership]')).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  bar.locator('[data-saved-reset]').click();expect(v.locator('[data-filter-total]')).to_have_attribute('data-filter-total','61')
  p.goto(base+'/?page=recently-viewed',wait_until='domcontentloaded');period=p.locator('[data-viewed-period]');period.select_option('today');expect(p.locator('[data-viewed-total]')).to_have_attribute('data-viewed-total','1');expect(p.get_by_text('Fixture blue',exact=True)).to_be_visible();period.select_option('yesterday');expect(p.locator('[data-viewed-total]')).to_have_attribute('data-viewed-total','1');expect(p.get_by_text('বিশেষ_চিহ্ন% A',exact=True)).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert snap()==initial;c.close();print('PASS',w,lang,'retained facets and literal option SKU on complete owner shelf, Dhaka at 23:59:59/00:00:01, one actual product per day, no commerce or private history writes.',flush=True)
 b.close()
