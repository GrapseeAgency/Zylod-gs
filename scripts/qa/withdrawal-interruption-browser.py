"""Full buyer+seller withdrawal pages, local-only records and synthetic destinations."""
import json,os,re,sqlite3,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();dbp=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-withdrawal-browser-[\w-]+\.sqlite',str(dbp)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-withdrawal-browser-'):raise ValueError('Disposable fixture required')
db=sqlite3.connect('file:'+str(dbp)+'?mode=ro',uri=True)
def recorded(x):
 return db.execute('select payoutId,requestKey,receipt from withdrawalRequestReceipts where actorId=?',(x['id'],)).fetchall()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for x in json.loads(f.read_text()):
  if x['width'] in [360,768,1440] and x['role']=='buyer':time.sleep(61)
  buyer=x['role']=='buyer';bn=x['bn'];w=x['width'];s=lambda en,b:b if bn else en
  root=base+('/api/buyer/withdrawals' if buyer else '/api/wallet/withdraw');dest=base+'/?page='+('withdraw-money' if buyer else 'seller-payout-request')
  count={'write':0,'read':0};original={};number='000000907312'
  with b.new_context(viewport={'width':w,'height':860}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':x['token']}])
   c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+');if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':x['id'],'userType':x['signedRole']},'token':x['token']}}))+')')
   def file(r):
    count['write']+=1;key=r.request.headers['idempotency-key'];body=r.request.post_data_json;assert r.request.headers['x-zylod-reviewed-owner']==x['id'] and re.fullmatch('[0-9a-f]{64}',r.request.headers['x-zylod-reviewed-funds'])
    assert body['accountNumber']==number and body['amount']==50.01
    if not original:
     original.update(key=key,body=body)
     if x['committed']:
      ack=r.fetch();assert ack.status==201,ack.text()
     r.abort()
    else:
     assert key==original['key'] and body==original['body'];r.continue_()
   def read(r):
    count['read']+=1;assert r.request.method=='GET' and not r.request.post_data and r.request.headers['idempotency-key']==original['key'];r.continue_()
   c.route(root+'/reviewed-file',file);c.route(root+'/receipt',read)
   p=c.new_page();p.set_default_timeout(18000)
   def prepare(destNumber=number,expectReview=True):
    p.get_by_test_id('withdrawal-amount').fill('৫০.০১' if bn else '50.01')
    p.get_by_test_id('withdrawal-bank').fill('QA Bank')
    p.get_by_test_id('withdrawal-number').fill(destNumber)
    p.get_by_test_id('withdrawal-holder').fill('QA Beneficiary')
    p.get_by_role('button',name=s('Review withdrawal request','উত্তোলনের আবেদন পর্যালোচনা করুন'),exact=True).click()
    if not expectReview:return
    expect(p.get_by_role('heading',name=s('Review withdrawal request','উত্তোলনের আবেদন পর্যালোচনা করুন'))).to_be_visible()
    expect(p.get_by_text('•••• '+number[-4:],exact=False)).to_be_visible()
    assert number not in p.locator('body').inner_text()
    p.get_by_role('button',name=s('Show destination you entered','আপনার লেখা পূর্ণ গন্তব্য দেখুন')).click();assert number in p.locator('body').inner_text()
    p.get_by_role('button',name=s('Hide full destination','পূর্ণ গন্তব্য লুকান')).click();assert number not in p.locator('body').inner_text()
    expect(p.get_by_test_id('withdrawal-projection')).to_be_visible()
   try:
    p.goto(dest,wait_until='domcontentloaded');prepare()
    assert count=={'write':0,'read':0} and not recorded(x)
    confirm=p.get_by_role('button',name=s('File withdrawal request','উত্তোলনের আবেদন জমা দিন'),exact=True)
    confirm.click()
    check=p.get_by_role('button',name=s('Check original filing','আগের আবেদন খুঁজুন'),exact=True);expect(check).to_be_enabled()
    values=p.evaluate('Object.entries(localStorage).filter(x=>x[0].startsWith("zylod:reviewed-withdrawal:")).map(x=>JSON.parse(x[1]))');assert len(values)==1 and set(values[0])=={'key','snapshot','digest'} and values[0]['key']==original['key'];assert number not in json.dumps(values) and 'QA Beneficiary' not in json.dumps(values) and 'QA Bank' not in json.dumps(values)
    assert len(recorded(x))==int(x['committed'])
    p.close();p=c.new_page();p.set_default_timeout(20000);p.goto(dest,wait_until='domcontentloaded');check=p.get_by_role('button',name=s('Check original filing','আগের আবেদন খুঁজুন'),exact=True);confirm=p.get_by_role('button',name=s('File withdrawal request','উত্তোলনের আবেদন জমা দিন'),exact=True);expect(check).to_be_enabled()
    assert count=={'write':1,'read':0}
    with p.expect_response(lambda r:r.url==root+'/receipt') as looked:check.click()
    assert looked.value.status==(200 if x['committed'] else 404)
    if not x['committed']:
     assert not recorded(x)
     p.get_by_role('button',name=s('Review details using the same reference','একই রেফারেন্সে তথ্য পর্যালোচনা করুন')).click()
     expect(p.get_by_test_id('withdrawal-holder')).to_have_value('')
     prepare('999999'+number[-6:],False);expect(p.get_by_test_id('withdrawal-error')).to_be_visible();assert count['write']==1
     prepare()
     with p.expect_response(lambda r:r.url==root+'/reviewed-file') as second:confirm.click()
     assert second.value.status==201
    expect(p.get_by_role('heading',name=s('Original withdrawal filing','মূল উত্তোলন আবেদনের স্বীকারপত্র'))).to_be_visible()
    rows=recorded(x);assert len(rows)==1;rid,key,receipt=rows[0];assert key==original['key'] and number not in receipt
    expect(p.get_by_text(rid,exact=True).first).to_be_visible()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    assert db.execute('select count(*) from auditLogs where actorId=? and entityId=?',(x['id'],rid)).fetchone()[0]==1
    assert db.execute('select balance from wallets where userId=?',(x['id'],)).fetchone()[0]==180.02
    assert count=={'write':1 if x['committed'] else 2,'read':1}
    meta=json.loads(receipt)['data'];assert meta['availableAfter']==114.99 and meta['onHoldAfter']==65.03
    # Legitimate, separate, synthetic pending withdrawal changes the totals while the second review is open.
    p.get_by_role('button',name=s('Prepare another request','অন্য একটি আবেদন প্রস্তুত করুন')).click();prepare();c.unroute(root+'/reviewed-file',file)
    extra=c.request.post(root+'/file',headers={'Idempotency-Key':str(uuid.uuid4())},data={'amount':50,'method':'bank','accountNumber':'synthetic-000009','holderName':'Other reviewed fixture'});assert extra.status==201
    with p.expect_response(lambda r:r.url==root+'/reviewed-file') as stale:confirm.click()
    assert stale.value.status==409 and stale.value.json()['code']=='withdrawal_review_changed';expect(p.get_by_test_id('withdrawal-error')).to_be_visible();assert len(recorded(x))==2
    print('PASS',w,x['role'],'BN' if bn else 'EN','committed before lost response' if x['committed'] else 'unknown lookup then deliberate same-key filing','; original survives tab closure, changed same-suffix destination not resent, exact BDT 65.03 held / 114.99 available, stale next review refused, no debit or transfer.')
   except Exception:
    print('FAIL',w,x['role'],p.locator('body').inner_text()[-1250:]);raise
 b.close()
assert db.execute('select count(*) from walletTransactions').fetchone()[0]==0
assert db.execute('select count(*) from payments').fetchone()[0]==0
