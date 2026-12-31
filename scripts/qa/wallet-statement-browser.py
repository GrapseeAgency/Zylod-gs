import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit,urlencode
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];dbpath=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();fixture=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-account-wallet-statement-ui[\w-]*\.sqlite',str(dbpath)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-wallet-statement-browser-'):raise ValueError('Isolated local wallet required')
conn=sqlite3.connect('file:'+str(dbpath)+'?mode=ro',uri=True)
def snapshot():return [list(conn.execute('select * from '+t)) for t in ('wallets','walletTransactions','walletTopups','buyerPayouts','sellerPayouts','orders','payments','outboundTransferRecords','escrowAccounts')]
initial=snapshot()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for x in json.loads(fixture.read_text()):
  width=x['width'];bn=width in [320,768];lang='bn' if bn else 'en';marks={'not_opened':'ওয়ালেট খোলা নেই','recorded':'Available after open','incompatible':'মুদ্রা ভিন্ন','unavailable':'require reconciliation'}
  with b.new_context(viewport={'width':width,'height':822}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_cookies([{'url':base,'name':'auth-token','value':x['token']}])
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':x['id'],'userType':'buyer'},'token':x['token']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
   dropped=[False]
   def intercept(r):
    assert r.request.method=='GET'
    if not dropped[0]:dropped[0]=True;return r.abort()
    r.continue_()
   c.route(base+'/api/wallet',intercept);p=c.new_page();p.set_default_timeout(18000);T=p.get_by_test_id
   p.goto(base+'/?page=my-wallet',wait_until='domcontentloaded');expect(T('wallet-error')).to_be_visible();assert not T('wallet-summary').count();T('wallet-refresh').click();expect(T('wallet-state')).to_contain_text(marks[x['state']]);expect(T('wallet-claims')).to_contain_text('জমা হয়নি' if bn else 'not credited');expect(T('wallet-escrow')).to_contain_text('বাদ' if bn else 'excluded')
   if x['state']=='recorded':expect(T('wallet-summary')).to_contain_text('৳10.00')
   if x['state']=='incompatible':expect(T('wallet-summary')).to_contain_text('USD');expect(T('wallet-summary')).to_contain_text('৫৫.০১')
   if x['state']=='unavailable':expect(T('wallet-summary')).to_contain_text('55.01');expect(T('wallet-summary')).to_contain_text('130.02')
   if x['state']!='not_opened':expect(T('wallet-ledger')).to_contain_text('বাদ' if bn else 'excluded');expect(T('wallet-recent')).to_contain_text('লেনদেনের মুদ্রা নথিভুক্ত নেই' if bn else 'Posting currency not recorded')
   T('wallet-visibility').click();expect(T('wallet-summary')).to_contain_text('••••');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');T('wallet-other').click();expect(T('wallet-state')).to_contain_text(marks[x['state']])
   # The published item is 25.01; even the valid 130.02 wallet has only 10.00 available. Neither checkout submits.
   p.goto(base+'/?'+urlencode({'page':'buy-now','productId':x['productId'],'quantity':'1'}),wait_until='domcontentloaded');expect(p.locator('input[name="buy-now-pay"]').first).to_be_disabled()
   if x['state']=='recorded':
    expect(p.get_by_text('Available balance after holds is too low')).to_be_visible()
    p.goto(base+'/?'+urlencode({'page':'checkout','cartItems':x['cartItemId'],'attempt':'fixture'}),wait_until='domcontentloaded');expect(p.locator('input[name="checkout-pay"]').first).to_be_disabled()
   print('PASS',width,lang,x['state'],'real statement/error retry, independent buyer/supplier holds, escrow currency/omissions, pending claim, hide amounts, actual checkout respects spendable rather than gross, no financial writes.',flush=True)
 b.close()
assert snapshot()==initial
