"""Drive owner-reviewed trade licensing through real bilingual web pages. Synthetic database only."""
import json,os,re,sqlite3,sys,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-registration-license-ui-[\w-]+\.sqlite',str(db)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-registration-license-ui-'):raise ValueError('Dedicated local registration fixture only')
a=json.loads(f.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);api=base+'/api/profile/business/license'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,False,True),(1440,True,False)]:
  for role in ['buyer','supplier']:
   actor=a[str(w)][role];ctx=b.new_context(viewport={'width':w,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':actor['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':actor['id'],'userType':role},'token':actor['token']}}))+')')
   p=ctx.new_page();p.set_default_timeout(16000);t=lambda n:p.get_by_test_id('registration-'+n);writes=[];reads=[];wr=lambda a,b:b if bn else a
   def ack(r):
    if r.request.method=='PATCH':
     key=r.request.headers['idempotency-key'];body=r.request.post_data_json;assert set(body)=={'ownerId','supplierProfileId','expectedRevision','expectedTradeLicenseNumber','tradeLicenseNumber','acceptVerificationReview'} and body['ownerId']==actor['id'];writes.append((key,body))
     if len(writes)==1:
      if landed:
       result=r.fetch();assert result.status==201,result.text()
      return r.abort()
    elif r.request.headers.get('idempotency-key'):assert r.request.method=='GET' and not r.request.post_data;reads.append(r.request.headers['idempotency-key'])
    r.continue_()
   p.route(api,ack)
   def prepare(v):
    t('number').fill(v);t('review').click();expect(t('terms')).to_contain_text(v);expect(t('submit')).to_be_disabled();t('agree').check()
   try:
    p.goto(base+'/?page=business-profile',wait_until='domcontentloaded');expect(t('main')).to_have_attribute('lang','bn' if bn else 'en');expect(t('industry')).to_have_text(wr('retailer','খুচরা বিক্রেতা') if role=='buyer' else wr('Not recorded','নথিভুক্ত নেই'));assert t('main').get_by_text('Wholesale & Manufacturing',exact=True).count()==0
    if role=='buyer':
     expect(t('number')).to_have_count(0);expect(t('main')).not_to_contain_text('ব্যক্তির নাম');p.get_by_role('button',name=wr('Review identity changes','পরিচয়ের পরিবর্তন পর্যালোচনা করুন'),exact=True).click();expect(p.get_by_test_id('identity-businessName')).to_have_value('');assert not writes;print('PASS',w,role,'no inferred company/industry or license writer; real identity handoff.');continue
    new='CHANGED-'+str(w)+'-0007';prepare(new);t('cancel').click();assert not writes;prepare(new);t('submit').click();expect(t('pending')).to_be_visible();local=p.evaluate("Object.entries(localStorage).filter(x=>x[0].startsWith('zylod:trade-registration:')).map(x=>JSON.parse(x[1]))");assert len(local)==1 and set(local[0])=={'key','revision'}
    p.reload(wait_until='domcontentloaded')
    if not landed:
     expect(t('fresh')).to_be_visible();t('fresh').click();expect(t('number')).to_have_value('');prepare(new);t('submit').click();assert len(writes)==2 and writes[0][0]!=writes[1][0]
    expect(t('receipt')).to_contain_text('••••0007');expect(t('receipt')).not_to_contain_text('CHANGED');expect(t('current')).to_contain_text(new);expect(t('main').get_by_role('list')).to_contain_text(wr('pending','অপেক্ষমাণ'));assert reads==[writes[0][0]]
    prepare('MY-LOCAL-'+str(w));c=ctx.request.get(api).json()['data'];external={'ownerId':actor['id'],'supplierProfileId':c['supplierProfileId'],'expectedRevision':c['revision'],'expectedTradeLicenseNumber':c['tradeLicenseNumber'],'tradeLicenseNumber':'OTHER-'+str(w),'acceptVerificationReview':True}
    assert ctx.request.patch(api,data=external,headers={'Idempotency-Key':str(uuid.uuid4())}).status==201;t('submit').click();expect(t('error')).to_be_visible();expect(t('current')).to_contain_text('OTHER-'+str(w));expect(t('number')).to_have_value('MY-LOCAL-'+str(w))
    assert conn.execute('select count(*) from supplierLicenseFilings where userId=?',(actor['id'],)).fetchone()[0]==2
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');print('PASS',w,role,'BN' if bn else 'EN','actual conditional license, same-suffix normalized receipt, no source number in recovery storage, conflict + changed document status.')
   finally:ctx.close()
 b.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['orders','payments','walletTransactions','addresses'])
