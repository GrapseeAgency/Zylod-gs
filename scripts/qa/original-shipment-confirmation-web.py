"""Open the real split-shipment confirmation, its statement handoff, then an old order without source terms."""
import json, os, re, sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-dashboard-order-rows-confirmation-[\w-]+\.sqlite',str(file)):raise ValueError('Dedicated local split-shipment fixture required')
who=json.loads(Path(str(file)+'.fixture.json').read_text())['buyers'][0]
db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
def state():return {t:db.execute('select * from '+t+' order by rowid').fetchall() for t in ['orders','subOrders','orderItems','payments','products','productVariants','walletTransactions']}
before=state()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  w=lambda a,z:z if bn else a
  with b.new_context(viewport={'width':width,'height':840}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':who['token']}]);assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':who['id'],'userType':'buyer'},'token':who['token']}}))+')')
   p=c.new_page();p.set_default_timeout(20000);p.goto(base+'/?page=order-confirmation&orderId=confirmation-split',wait_until='domcontentloaded')
   cards=p.get_by_role('article');expect(cards).to_have_count(3)
   north=cards.filter(has_text='north-free');south=cards.filter(has_text='south-separate');cancelled=cards.filter(has_text='north-cancelled')
   for exact in ['Original north linen','Weave: Crimson weave','SKU: ORIGINAL-051',w('2.25 bundles (1.125 kg)','২.২৫ বান্ডিল (১.১২৫ কেজি)')]:expect(north).to_contain_text(exact)
   expect(north).to_contain_text(w('Shipped','পাঠানো হয়েছে'));expect(north).to_contain_text(w('8 Dec 2026','৮ ডিসে'));expect(north).to_contain_text(w('0.00','০.০০'))
   expect(south).to_contain_text(w('Not quoted separately on this record','এই নথিতে ভাড়া উল্লেখ নেই'));expect(south).to_contain_text(w('Not recorded','নথিভুক্ত নেই'))
   expect(cancelled).to_contain_text(w('Cancelled','বাতিল'));expect(cancelled).to_contain_text(w('3.14','৩.১৪'))
   expect(p.get_by_text(w('Recorded order total','নথিভুক্ত অর্ডারের মোট'),exact=True).locator('..')).to_contain_text(w('32.50','৩২.৫০'))
   assert not any(s in p.locator('body').inner_text() for s in ['Renamed current catalog only','UNRELATED-REPLACEMENT','Changed option','24 boxes'])
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   stmt=p.get_by_role('button',name=w('Open order statement','অর্ডারের হিসাব দেখুন'));stmt.focus();p.keyboard.press('Enter');p.wait_for_url(re.compile('(?=.*page=order-receipt)(?=.*orderId=confirmation-split)'))
   p.goto(base+'/?page=order-confirmation&orderId=x-legacy',wait_until='domcontentloaded')
   expect(p.get_by_text(w('Original product name not recorded','অর্ডারকালীন পণ্যের নাম নথিভুক্ত নেই'),exact=True)).to_be_visible()
   expect(p.get_by_text(re.compile(w('Original unit not recorded','অর্ডারকালীন একক নথিভুক্ত নেই')))).to_be_visible()
   assert 'Renamed current catalog only' not in p.locator('body').inner_text()
   print('PASS',width,'BN' if bn else 'EN','three shipments, cancelled vs shipped, quoted zero vs unquoted, exact original 1.125 kg pack and original SKU after catalog change; legacy source honest.')
 b.close()
assert state()==before
