"""Actual buyer pages/HTTP, isolated DB only. The app must never issue a financial writer."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-browser-evidence-[\w-]+/fixture.sqlite',str(db)):raise ValueError('Disposable localhost required')
actors=json.loads((db.parent/'actors.json').read_text())
expect.set_options(timeout=30000)
sql=sqlite3.connect(db); snap=lambda: tuple(sql.execute('SELECT COUNT(*) FROM '+table).fetchone()[0] for table in ['orders','payments','refunds','walletTransactions','outboundTransferRecords'])
snap0=snap()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in [320,360,768,1440]:
  a=actors[str(w)];bn=w in (320,768);lang='bn' if bn else 'en'
  c=b.new_context(viewport={'width':w,'height':880});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','url':base,'value':a['token']}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':a['id'],'userType':'buyer'},'token':a['token'],'isAuthenticated':True}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=c.new_page();p.set_default_timeout(30000);requests=[];p.on('request',lambda r:requests.append((r.method,urlsplit(r.url).path)))
  def goto(page):p.goto(base+'/?page='+page,wait_until='domcontentloaded')
  def fits():assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),(w,p.url)
  goto('payment-pending');arc=p.locator('[data-payment-attempt-archive]');expect(arc).to_have_attribute('lang',lang);expect(arc.locator('[data-attempt-id]')).to_have_count(20);arc.get_by_role('button',name='আরও দেখুন' if bn else 'Load more').click()
  id=f'p-{w}-00';arc.locator(f'[data-attempt-id="{id}"]').click();d=arc.locator(f'[data-attempt-detail="{id}"]');expect(d).to_contain_text('buyer-ref-'+str(w));fits()
  sql.execute('UPDATE payments SET status=?,gatewayResponse=? WHERE id=?',('failed',json.dumps({'submittedAt':'2026-12-10T12:00:00.000Z','verification':{'action':'reject','actorType':'seller','at':'2026-12-11T15:00:00.000Z'}}),id));sql.commit()
  d.get_by_role('button',name='রেকর্ডটি আবার দেখুন' if bn else 'Check this record again').click();expect(d).to_contain_text('প্রত্যাখ্যান' if bn else 'rejected');expect(arc.locator(f'[data-attempt-id="{id}"]')).to_have_count(0)
  d.get_by_role('button',name='মূল অর্ডার দেখুন' if bn else 'Open original order').click();p.wait_for_url(re.compile('.*page=order-detail.*'));assert 'order-'+str(w) in p.url
  goto('payment-failed');arc=p.locator('[data-payment-attempt-archive]');old=f'old-{w}';arc.locator(f'[data-attempt-id="{old}"]').click();expect(arc.locator(f'[data-attempt-detail="{old}"]')).to_contain_text('কারণ নিশ্চিত নয়' if bn else 'no confirmed reason');assert 'PRIVATE-NOT' not in arc.inner_text();fits()
  goto('refund-to-wallet');arc=p.locator('[data-refund-archive]');expect(arc.locator('[data-refund-id]')).to_have_count(20);arc.get_by_role('button',name='আরও দেখুন' if bn else 'Load more').click()
  rid=f'r-{w}-00';arc.locator(f'[data-refund-id="{rid}"]').click();d=arc.locator(f'[data-refund-detail="{rid}"]');expect(d).to_contain_text('অপারেটর' if bn else 'operator');expect(d).to_contain_text('নিশ্চিত নয়' if bn else 'not confirmed');fits();assert 'PRIVATE-EVIDENCE' not in arc.inner_text()
  arc.locator('[data-wallet-refunds]').click();entry=p.locator(f'[data-wallet-entry="credit-{w}"]');expect(entry).to_be_visible();expect(p.locator(f'[data-wallet-entry="unrelated-{w}"]')).to_have_count(0);expect(entry).to_contain_text('USD' if bn else 'USD',ignore_case=True) if 'USD' in entry.inner_text() else expect(entry).to_contain_text('$');fits()
  assert not [(m,u) for m,u in requests if m not in ('GET','HEAD','OPTIONS') and u.startswith(('/api/payments','/api/wallet','/api/orders','/api/returns'))];c.close();print('PASS',w,lang,'list, delayed status, original order, uncertain failure, attested refund and separate stamped wallet credit',flush=True)
 b.close()
assert snap()==snap0
