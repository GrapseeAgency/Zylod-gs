import json,os,re,sqlite3,sys,time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-contact-browser-[\w-]+\.sqlite',str(db)) or file.parent.parent!=Path('/tmp') or not file.parent.name.startswith('zylod-contact-ui-'):raise ValueError('Only synthetic loopback contact/browser QA')
a=json.loads(file.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,lang in [(320,'bn'),(360,'en'),(768,'bn'),(1440,'en')]:
  if w==768:time.sleep(61)
  for group in ['complete','verified','supplier']:
   u=a[str(w)][group];role='supplier' if group=='supplier' else 'buyer';ctx=b.new_context(viewport={'width':w,'height':850})
   ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'name':'auth-token','value':u['token'],'url':base}]);ctx.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+');if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')')
   p=ctx.new_page();p.set_default_timeout(18000);T=p.get_by_test_id;forbidden=[];p.on('request',lambda r:forbidden.append(r.url) if r.method not in ('GET','HEAD') and any(v in r.url for v in ['/api/orders','/api/auth/otp','/api/auth/verify-email','/api/payments','/api/profile/verification']) else None)
   try:
    with p.expect_response(lambda r:r.url==base+'/api/profile/verification' and r.status==200) as result:p.goto(base+'/?page='+('supplier-profile' if group=='supplier' else 'buyer-profile'),wait_until='domcontentloaded')
    assert result.value.json()['data']['ownerId']==u['id'];p.wait_for_function("()=>JSON.parse(localStorage.getItem('b2b-auth-storage')||'{}')?.state?.user?.hasOwnProperty('profileCompletionPct')");store=p.evaluate("JSON.parse(localStorage.getItem('b2b-auth-storage')).state.user")
    if group=='supplier':
     assert store['profileCompletionPct'] is None and store['isProfileComplete'] is None;expect(T('account-evidence-banner')).to_contain_text('সরবরাহকারী' if lang=='bn' else 'supplier')
    else:
     assert store['businessName']=='Actual buyer business '+str(w)
     if group=='verified':assert store['profileCompletionPct']==35 and store['isPhoneVerified'];expect(T('account-evidence-banner')).to_have_count(0)
     else:assert store['profileCompletionPct']==100 and not store['isEmailVerified'];expect(T('account-evidence-banner')).to_contain_text('ক্যাশ অন ডেলিভারি' if lang=='bn' else 'Cash on Delivery')
    if group!='verified':
     T('account-evidence-open').click();expect(T('verification-records')).to_be_visible();expect(T('contact-email')).to_contain_text(('নথিভুক্ত নেই' if lang=='bn' else 'Not recorded') if group=='complete' else ('যাচাই করা হয়নি' if lang=='bn' else 'Not verified'));assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    assert not forbidden;print('PASS',w,lang,group,'ordinary signed-in profile/verified contact records and role-scoped shell; no verification request, order or payment.',flush=True)
   finally:ctx.close()
 b.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['orders','payments','otpCodes','walletTransactions'])
