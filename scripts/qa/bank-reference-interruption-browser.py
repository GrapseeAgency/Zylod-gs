"""Real bank form interrupted before/after a synthetic save. Current shelf != original receipt."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];fixture=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-storefront-terms-[\w-]+\.sqlite',str(file)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-storefront-browser-'):raise ValueError('Disposable bank-browser fixture required')
f=json.loads(fixture.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
evidence=lambda:{t:db.execute('select * from '+t).fetchall() for t in ['wallets','walletTransactions','payments','orders','buyerPayouts','sellerPayouts']}
before=evidence();api=base+'/api/bank-accounts'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,committed,seller in [(320,True,True,False),(360,False,False,True),(768,True,False,False),(1440,False,True,True)]:
  user=f['sellers'][0] if seller else f['buyer'];role='supplier' if seller else 'buyer';s=lambda en,b:b if bn else en
  dest='add-bank-account' if seller else 'add-payment-method';label='QA Bank '+str(w);number='000393000'+str(w).zfill(4);holder='QA held beneficiary '+str(w);counts={'write':0,'read':0};orig={}
  with b.new_context(viewport={'width':w,'height':860}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':user['token']}]);owner=c.request.get(base+'/api/profile/me').json()['data']['id'];assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':owner,'userType':role},'token':user['token']}}))+')')
   def post(r):
    counts['write']+=1;k=r.request.headers['idempotency-key'];body=r.request.post_data_json
    if not orig:
     orig.update(key=k,body=body)
     if committed:
      ack=r.fetch();assert ack.status==201,ack.text();orig['id']=ack.json()['data']['id']
     r.abort()
    else:assert k==orig['key'] and body==orig['body'];r.continue_()
   def read(r):
    counts['read']+=1;assert r.request.method=='GET' and not r.request.post_data and r.request.headers['idempotency-key']==orig['key'];r.continue_()
   c.route(api+'/file',post);c.route(api+'/receipt',read)
   p=c.new_page();p.set_default_timeout(20000)
   def bank_tab():
    if dest=='add-payment-method':p.get_by_role('button',name='Bank',exact=True).click()
   def fields():
    box=p.locator('form').filter(has=p.get_by_role('heading',name=s('Save a bank reference','ব্যাংক হিসাবের তথ্য সংরক্ষণ করুন'))).get_by_role('textbox')
    for i,val in enumerate([label,number,holder]):box.nth(i).fill(val)
   try:
    p.goto(base+'/?page='+dest,wait_until='domcontentloaded');bank_tab();fields()
    save=p.get_by_role('button',name=s('Save reference','তথ্য সংরক্ষণ করুন'),exact=True);save.click()
    check=p.get_by_role('button',name=s('Check original filing','আগের আবেদন খুঁজুন'),exact=True);expect(check).to_be_enabled()
    val=p.evaluate('JSON.stringify(sessionStorage)');assert orig['key'] in val and number not in val and holder not in val
    if committed:
     assert c.request.delete(api+'/'+orig['id']).ok
     replacement=c.request.post(api,data={**orig['body'],'accountNumber':'999'+number,'isDefault':True});assert replacement.status==201
     repl=replacement.json()['data'];assert repl['id']!=orig['id'] and repl['last4']==number[-4:]
    p.reload(wait_until='domcontentloaded');bank_tab();expect(check).to_be_enabled()
    with p.expect_response(lambda r:r.url==api+'/receipt') as lookup:check.click()
    assert lookup.value.status==(200 if committed else 404) and counts=={'write':1,'read':1}
    if committed:
     expect(p.get_by_role('heading',name=s('Original bank reference filing','ব্যাংক তথ্য সংরক্ষণের আগের স্বীকারপত্র'))).to_be_visible()
     expect(p.get_by_text(orig['id'],exact=True)).to_be_visible()
     assert number not in p.locator('body').inner_text() and holder not in p.locator('body').inner_text()
     assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
     live=c.request.get(api).json()['data'];assert not any(x['id']==orig['id'] for x in live) and any(x['id']==repl['id'] and x['isDefault'] for x in live)
     c.request.delete(api+'/'+repl['id'])
    else:
     assert db.execute('select count(*) from bankReferenceFilingReceipts where actorId=? and requestKey=?',(owner,orig['key'])).fetchone()[0]==0
     p.get_by_role('button',name=s('Review details using the same reference','একই রেফারেন্সে তথ্য পর্যালোচনা করুন')).click()
     expect(p.locator('form').get_by_role('textbox').nth(1)).to_have_value('')
     fields()
     with p.expect_response(lambda r:r.url==api+'/file') as saved:save.click()
     assert saved.value.status==201 and saved.value.json()['created'];rid=saved.value.json()['data']['id']
     assert counts=={'write':2,'read':1};c.request.delete(api+'/'+rid)
    assert db.execute('select count(*) from bankReferenceFilingReceipts where actorId=? and requestKey=?',(owner,orig['key'])).fetchone()[0]==1
    print('PASS',w,role,'BN' if bn else 'EN','original receipt after removal and same-last4 replacement' if committed else 'unfiled lookup, blank private fields after reload and explicit same-key save')
   except Exception:
    print('FAIL visible controls:',p.get_by_role('button').all_text_contents()[-15:]);raise
 b.close()
assert before==evidence()
