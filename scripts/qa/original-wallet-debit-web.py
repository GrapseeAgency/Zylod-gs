"""Read saved confirmations on an isolated migrated or fresh wallet database. Never file an order."""
import json, os, re, sqlite3, sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();fixture=Path(sys.argv[1]).resolve();legacy=os.environ.get('QA_UNSTAMPED')=='1'
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-wallet-native-051-[\w-]+\.sqlite',str(file)) or not re.fullmatch(r'/tmp/zylod-wallet-native-051-[\w-]+\.json',str(fixture)):raise ValueError('Fresh local 051 confirmation fixture only')
f=json.loads(fixture.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
def state():
 return {t:db.execute('select * from '+t+' order by rowid').fetchall() for t in ['orders','payments','wallets','walletTransactions','escrowAccounts','products','cartItems']}
before=state();api=base+'/api/orders/'+f['order']
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  with b.new_context(viewport={'width':width,'height':850}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':f['token']}])
   assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':f['id'],'userType':'buyer'},'token':f['token']}}))+')')
   p=c.new_page();p.set_default_timeout(20000)
   with p.expect_response(lambda r:r.url==api and r.request.method=='GET') as reply:p.goto(base+'/?page=order-confirmation&orderId='+f['order'],wait_until='domcontentloaded')
   order=reply.value.json()['data'];assert order['paymentStatus']=='paid' and order['payments'][0]['id']==f['payment']
   proof=order['payments'][0]['walletDebitEvidence']
   expect(p.get_by_role('heading',name='অর্ডার নথিভুক্ত হয়েছে' if bn else 'Order recorded')).to_be_visible()
   if legacy:
    assert proof is None
    expect(p.get_by_text(re.compile('আবার পরিশোধ করবেন না' if bn else 'Do not pay again'))).to_be_visible()
   else:
    assert proof['orderId']==f['order'] and proof['paymentId']==f['payment'] and proof['amount']==10.01 and proof['currency']=='BDT'
    expect(p.get_by_text(re.compile(re.escape(proof['walletTransactionId'])))).to_be_visible()
    expect(p.get_by_text(re.compile('মূল ওয়ালেট কর্তন: ' if bn else 'Original wallet debit: '))).to_be_visible()
   assert 'Use the payment instructions on the order to pay' not in p.locator('body').inner_text()
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   print('PASS',width,'BN' if bn else 'EN','previous server recorded paid, original debit not established' if legacy else 'recorded paid with exact dated BDT ledger posting',flush=True)
 b.close()
assert before==state()
