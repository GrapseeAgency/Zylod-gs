"""Four real browser views of the disposable fixture from supplier-earnings-evidence-smoke.ts."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-earnings-evidence-[\w-]+/fixture.sqlite',str(db)):raise ValueError('Disposable localhost required')
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
before=lambda: tuple(sql.execute('SELECT COUNT(*) FROM '+t).fetchone()[0] for t in ['orders','payments','escrowAccounts','walletTransactions','sellerPayouts','outboundTransferRecords'])
original=before();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in [320,360,768,1440]:
  lang='bn' if w in (320,768) else 'en';bn=lang=='bn'
  c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a['seller'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'seller','userType':'supplier'},'isAuthenticated':True,'token':a['seller']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=c.new_page();p.set_default_timeout(30000);writes=[];p.on('request',lambda r:writes.append((r.method,urlsplit(r.url).path)) if r.method not in ['GET','OPTIONS','HEAD'] else None)
  p.goto(base+'/?page=earnings-dashboard',wait_until='domcontentloaded');e=p.locator('[data-supplier-earnings]');expect(e).to_have_attribute('lang',lang)
  e.locator('select').select_option('custom');e.locator('[data-earnings-from]').fill('2026-12-10');e.locator('[data-earnings-to]').fill('2026-12-10');e.locator('[data-earnings-apply]').click();f=e.locator('[data-earnings-figures]');expect(f).to_contain_text('২২.২৫' if bn else '22.25');expect(f).to_contain_text('৭.২৫' if bn else '7.25');expect(f).to_contain_text('USD');expect(f.locator('[data-sales-day="2026-12-10"]')).to_contain_text('২২.২৫' if bn else '22.25');expect(f).to_contain_text('নিশ্চিত' if bn else 'Not established');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  f.get_by_role('button',name='সরবরাহকারীর বিবরণী দেখুন' if bn else 'Open supplier statements').click();s=p.locator('[data-supplier-statements]');s.locator('[data-statement-number]').fill('ORDER-split');s.get_by_role('button',name='বিবরণী খুঁজুন' if bn else 'Find statements').click();expect(s.locator('[data-statement-id]')).to_have_count(1);s.locator('[data-statement-id="split"]').click();d=s.locator('[data-statement-detail="split"]');expect(d).to_contain_text('৭.২৫' if bn else '7.25');expect(d).to_contain_text('নথিভুক্ত নেই' if bn else 'Not recorded')
  s.locator('[data-statement-number]').fill('ORDER-prior');s.get_by_role('button',name='বিবরণী খুঁজুন' if bn else 'Find statements').click();s.locator('[data-statement-id="prior"]').click();expect(s.locator('[data-statement-detail="prior"]')).to_contain_text('নিশ্চিত নয়' if bn else 'Not established')
  s.locator('[data-statement-number]').fill('ORDER-not-ours');s.get_by_role('button',name='বিবরণী খুঁজুন' if bn else 'Find statements').click();expect(s).to_contain_text('বিবরণী নেই' if bn else 'No matching');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  s.locator('[data-statement-number]').fill('');s.locator('[data-statement-evidence]').select_option('held_record');s.locator('[data-settle-from]').fill('2026-11-16');assert s.locator('[data-apply-settlement]').is_disabled()
  s.locator('[data-settle-to]').fill('2026-11-16');s.locator('[data-apply-settlement]').click();expect(s.locator('[data-evidence-counts]')).to_contain_text('২২' if bn else '22')
  s.get_by_role('button',name='আরও দেখুন' if bn else 'Load more').click();expect(s.locator('[data-statement-id]')).to_have_count(22);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  s.locator('[data-statement-evidence]').select_option('posted_bdt');s.locator('[data-apply-settlement]').click();expect(s.locator('[data-statement-id]')).to_have_count(9)
  s.locator('[data-statement-id="scope-23"]').click();expect(s.locator('[data-statement-detail="scope-23"]')).to_contain_text('নথিভুক্ত নেই' if bn else 'Not recorded')
  assert not [(m,u) for m,u in writes if u.startswith(('/api/finance','/api/wallet','/api/orders'))];c.close();print('PASS',w,lang,'matched Dhaka date range, original own order, separate evidence and unconfirmed values',flush=True)
 b.close()
assert before()==original
