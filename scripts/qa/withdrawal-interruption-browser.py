"""Full buyer+seller withdrawal pages, local-only records and synthetic destinations."""
import json,os,re,sqlite3,sys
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
  buyer=x['role']=='buyer';bn=x['bn'];w=x['width'];s=lambda en,b:b if bn else en
  root=base+('/api/buyer/withdrawals' if buyer else '/api/wallet/withdraw');dest=base+'/?page='+('withdraw-money' if buyer else 'seller-payout-request')
  count={'write':0,'read':0};original={};number='000000907312'
  with b.new_context(viewport={'width':w,'height':860}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':x['token']}])
   assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':x['id'],'userType':x['role']},'token':x['token']}}))+')')
   def file(r):
    count['write']+=1;key=r.request.headers['idempotency-key'];body=r.request.post_data_json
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
   c.route(root+'/file',file);c.route(root+'/receipt',read)
   p=c.new_page();p.set_default_timeout(18000)
   def prepare():
    p.get_by_label('Payout amount in BDT').fill('৫০.০১' if bn else '50.01')
    p.get_by_label('Destination bank').fill('QA Bank')
    p.get_by_placeholder('13-16 digit account number').fill(number)
    p.get_by_placeholder('Exact legal name on account').fill('QA Beneficiary')
    p.get_by_role('button',name=s('Review withdrawal request','উত্তোলনের আবেদন পর্যালোচনা করুন'),exact=True).click()
    expect(p.get_by_role('heading',name=s('Review withdrawal request','উত্তোলনের আবেদন পর্যালোচনা করুন'))).to_be_visible()
    expect(p.get_by_text('•••• '+number[-4:],exact=False)).to_be_visible()
    assert number not in p.locator('body').inner_text()
   try:
    p.goto(dest,wait_until='domcontentloaded');prepare()
    assert count=={'write':0,'read':0} and not recorded(x)
    confirm=p.get_by_role('button',name=s('File withdrawal request','উত্তোলনের আবেদন জমা দিন'),exact=True)
    confirm.click()
    check=p.get_by_role('button',name=s('Check original filing','আগের আবেদন খুঁজুন'),exact=True);expect(check).to_be_enabled()
    values=p.evaluate('JSON.stringify(sessionStorage)');assert original['key'] in values and number not in values and 'QA Beneficiary' not in values and 'QA Bank' not in values
    assert len(recorded(x))==int(x['committed'])
    p.reload(wait_until='domcontentloaded');expect(check).to_be_enabled()
    assert count=={'write':1,'read':0}
    with p.expect_response(lambda r:r.url==root+'/receipt') as looked:check.click()
    assert looked.value.status==(200 if x['committed'] else 404)
    if not x['committed']:
     assert not recorded(x)
     p.get_by_role('button',name=s('Review details using the same reference','একই রেফারেন্সে তথ্য পর্যালোচনা করুন')).click()
     expect(p.get_by_placeholder('Exact legal name on account')).to_have_value('')
     prepare()
     with p.expect_response(lambda r:r.url==root+'/file') as second:confirm.click()
     assert second.value.status==201
    expect(p.get_by_role('heading',name=s('Original withdrawal filing','মূল উত্তোলন আবেদনের স্বীকারপত্র'))).to_be_visible()
    rows=recorded(x);assert len(rows)==1;rid,key,receipt=rows[0];assert key==original['key'] and number not in receipt
    expect(p.get_by_text(rid,exact=True).first).to_be_visible()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    assert db.execute('select count(*) from auditLogs where actorId=? and entityId=?',(x['id'],rid)).fetchone()[0]==1
    assert db.execute('select balance from wallets where userId=?',(x['id'],)).fetchone()[0]==180.02
    assert count=={'write':1 if x['committed'] else 2,'read':1}
    print('PASS',w,x['role'],'BN' if bn else 'EN','committed before lost response' if x['committed'] else 'unknown lookup then deliberate same-key filing','; one pending 50.01 hold, no destination persisted in the tab or receipt.')
   except Exception:
    print('FAIL',w,x['role'],p.locator('body').inner_text()[-1250:]);raise
 b.close()
assert db.execute('select count(*) from walletTransactions').fetchone()[0]==0
assert db.execute('select count(*) from payments').fetchone()[0]==0
