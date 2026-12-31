"""Only disposable synthetic role and verification records; do not send an OTP or read/upload a private file."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();api=base+'/api/profile/verification'
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-profile-evidence-[\w-]+\.sqlite',str(db)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-profile-evidence-'):raise ValueError('Synthetic local evidence only')
a=json.loads(f.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
def records():return {t:list(conn.execute('select * from '+t+' order by rowid')) for t in ['sellerVerificationDocuments','supplierProfiles','auditLogs','orders','payments','notifications']}
expected=records()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  for u in ['buyer','review','approved','nop']:
   actor=a[u];x=b.new_context(viewport={'width':w,'height':860});x.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());x.add_cookies([{'url':base,'name':'auth-token','value':actor['token']}]);assert x.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   after_setup=records()
   for table in expected:
    if table!='auditLogs':assert after_setup[table]==expected[table],table
   assert after_setup['auditLogs'][:-1]==expected['auditLogs']
   assert conn.execute('select actorId,action from auditLogs order by rowid desc limit 1').fetchone()==(actor['id'],'user_settings_updated')
   expected=after_setup
   x.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':actor['id'],'userType':actor['role']},'token':actor['token']}}))+')')
   p=x.new_page();p.set_default_timeout(17000);tr=lambda a,b:b if bn else a;T=p.get_by_test_id
   try:
    p.goto(base+'/?page=account-verification-badge',wait_until='domcontentloaded');expect(T('verification-records')).to_have_attribute('lang','bn' if bn else 'en');expect(T('contact-email')).to_be_visible()
    if u=='buyer':
     expect(T('contact-phone')).to_have_text(tr('Not recorded','নথিভুক্ত নেই'));expect(T('contact-email')).to_have_text(tr('Verified','যাচাইকৃত'));expect(T('supplier-review')).to_have_count(0)
    elif u=='nop':expect(T('supplier-review')).to_contain_text(tr('No supplier review profile','সরবরাহকারী পর্যালোচনার প্রোফাইল নথিভুক্ত নেই'))
    else:
     expect(T('supplier-decision')).to_have_text(tr('Under review','পর্যালোচনাধীন') if u=='review' else tr('Marketplace approval recorded','মার্কেটপ্লেসের অনুমোদন নথিভুক্ত'))
     if u=='review':expect(T('doc-trade_license')).to_contain_text(tr('Several records share','একাধিক রেকর্ডের সর্বশেষ সময় একই'));expect(T('doc-tin_certificate')).to_contain_text(tr('Pending review','পর্যালোচনার অপেক্ষায়'));expect(T('doc-nid_front')).to_contain_text(tr('Not recorded','নথিভুক্ত নেই'))
    if w==320 and u=='review':
     p.route(api,lambda r:r.abort(),times=1);p.get_by_role('button',name=tr('Refresh records','রেকর্ড হালনাগাদ করুন')).click();expect(T('verification-records').get_by_role('alert')).to_be_visible();expect(T('supplier-decision')).to_have_count(0);p.get_by_role('button',name=tr('Refresh records','রেকর্ড হালনাগাদ করুন')).click();expect(T('supplier-decision')).to_be_visible()
    body=T('verification-records').inner_text();assert not any(s in body for s in ['Gold Partner','Standard Merchant','private-kyc:','private-fixture-','50,000']);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   finally:x.close()
   assert records()==expected,'Viewing or refreshing verification records must not change any tracked table.'
  print('PASS',w,'BN' if bn else 'EN','four real account roles/states, scoped contact and documentary records, missing evidence is not approval, no invented rank, no private file read or verification, account, order, or payment writes.')
 b.close()
assert expected==records()
