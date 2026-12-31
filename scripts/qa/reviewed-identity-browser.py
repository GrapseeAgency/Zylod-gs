"""Owner-reviewed identity edits on the actual website, across four buyer + supplier pairs."""
import json,os,re,sqlite3,sys,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-identity-ui-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-identity-ui-'):raise ValueError('Only disposable local fixture')
a=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True);api=base+'/api/profile/identity'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn in [(320,True),(360,False),(768,False),(1440,True)]:
  for role in ['buyer','supplier']:
   actor=a[str(w)][role];ctx=b.new_context(viewport={'width':w,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':actor['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':actor['id'],'userType':role},'token':actor['token']}}))+')')
   p=ctx.new_page();p.set_default_timeout(15000);t=lambda n:p.get_by_test_id('identity-'+n);writes=[];reads=[];landed=w in [320,1440];field='fullName' if role=='buyer' else 'companyName'
   def intercept(r):
    if r.request.method=='PATCH':
     key=r.request.headers['idempotency-key'];body=r.request.post_data_json;assert body['ownerId']==actor['id'] and sorted(body['changes'])==[field] and body['acceptSupplierVerificationReview']==(role=='supplier');writes.append((key,body))
     if len(writes)==1:
      if landed:
       rr=r.fetch();assert rr.status==201,rr.text()
      return r.abort()
    if r.request.method=='GET' and r.request.headers.get('idempotency-key'):reads.append(r.request.headers['idempotency-key'])
    r.continue_()
   p.route(api,intercept)
   new='নতুন '+role+str(w)
   def prepare(value):
    t(field).fill(value);t('review').click();expect(t('terms')).to_be_visible()
    if role=='supplier':expect(t('submit')).to_be_disabled();t('kyc').check()
   try:
    p.goto(base+'/?page=edit-profile',wait_until='domcontentloaded');expect(t('editor')).to_have_attribute('lang','bn' if bn else 'en');prepare(new);assert len(writes)==0;t('cancel').click();prepare(new);t('submit').click();expect(t('pending')).to_be_visible()
    stored=p.evaluate("Object.entries(localStorage).filter(x=>x[0].startsWith('zylod:reviewed-identity:')).map(x=>JSON.parse(x[1]))");assert len(stored)==1 and set(stored[0])=={'digest','key'}
    p.reload(wait_until='domcontentloaded')
    if not landed:
     expect(t('review')).to_be_visible();t(field).fill(new+'x');t('review').click();expect(t('error')).to_be_visible();expect(t('terms')).to_have_count(0);prepare(new);t('submit').click()
    expect(t('receipt')).to_contain_text(new);assert len(writes)==(1 if landed else 2) and reads==[writes[0][0]];assert all(x==writes[0] for x in writes)
    c=ctx.request.get(api).json()['data'];assert c['values'][field]==new
    if role=='buyer':
     draft='আমার পরবর্তী পছন্দ';prepare(draft)
     other={'ownerId':actor['id'],'changes':{'fullName':{'expected':new,'value':'অন্য নাম'},'businessName':{'expected':'আদি প্রতিষ্ঠান','value':'নতুন ব্যবসা'}},'acceptSupplierVerificationReview':False}
     assert ctx.request.patch(api,data=other,headers={'Idempotency-Key':str(uuid.uuid4())}).status==201
     t('submit').click();expect(t('error')).to_be_visible();expect(t(field)).to_have_value(draft);expect(t('businessName')).to_have_value('নতুন ব্যবসা');expect(t('latest')).to_contain_text('অন্য নাম')
     t('review').click();expect(t('terms')).to_contain_text('অন্য নাম');t('submit').click();expect(t('receipt')).to_contain_text(draft)
     assert ctx.request.get(api).json()['data']['values']['businessName']=='নতুন ব্যবসা'
    else:
     assert c['supplierVerificationStatus']=='under_review';assert db.execute('select status from sellerVerificationDocuments where supplierId=?',('sp'+str(w),)).fetchone()[0]=='pending'
    assert 'private-synthetic-bankAccountName' not in p.locator('main').first.inner_text();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');print('PASS',w,role,'BN' if bn else 'EN','real targeted review, original recovery, independent field preserved and supplier status honest.')
   finally:ctx.close()
 b.close()
assert all(db.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['orders','payments','walletTransactions','profileAvatarFilings'])
