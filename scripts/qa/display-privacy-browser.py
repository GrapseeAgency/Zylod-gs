import json,os,re,sqlite3,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-display-privacy-reviewed-ui[\w-]*\.sqlite',str(db)) or file.parent.parent!=Path('/tmp') or not file.parent.name.startswith('zylod-display-ui-'):raise ValueError('Disposable local privacy settings only')
a=json.loads(file.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  if w==768:time.sleep(61)
  u=a[str(w)];lang='bn' if bn else 'en';ctx=b.new_context(viewport={'width':w,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);ctx.add_init_script('if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=ctx.new_page();p.set_default_timeout(20000);T=p.get_by_test_id;api=base+'/api/profile/privacy';written=[];reads=[];value=w in [320,768]
  def intercept(r):
   k=r.request.headers.get('idempotency-key')
   if r.request.method=='PATCH':
    c=r.request.post_data_json;assert k and c['ownerId']==u['id'] and c['acknowledgePreferenceOnly'];written.append((k,c))
    if len(written)==1:
     assert c['field']=='showEmail' and c['value']==value
     if landed:assert r.fetch().status==201
     return r.abort()
   elif k:assert r.request.method=='GET' and not r.request.post_data;reads.append(k)
   r.continue_()
  p.route(api,intercept)
  def choose(k,v):
   T('display-'+k).get_by_role('button').click();T('display-value').select_option(v);T('display-review').click();expect(T('display-confirm')).to_be_disabled();T('display-ack').check()
  try:
   p.goto(base+'/?page=account-settings',wait_until='domcontentloaded');p.locator('main').get_by_role('button',name='গোপনীয়তা' if bn else 'Privacy',exact=True).click();T('account-privacy-preferences').click();expect(T('display-showEmail')).to_be_visible()
   expect(T('display-showEmail')).to_contain_text(('ডিফল্ট' if bn else 'Platform default') if value else ('আগের' if bn else 'Older setting'));assert not written
   choose('showEmail',str(value).lower());T('display-draft').get_by_role('button',name='বাতিল' if bn else 'Cancel').click();assert not written
   choose('showEmail',str(value).lower());T('display-confirm').click();expect(T('display-pending')).to_be_visible();slot=p.evaluate('Object.entries(localStorage).filter(e=>e[0].startsWith("zylod:privacy-display:")).map(e=>JSON.parse(e[1]))');assert len(slot)==1 and set(slot[0])=={'key','digest'}
   p.reload(wait_until='domcontentloaded')
   if not landed:
    expect(T('display-forget')).to_be_visible();choose('showPhone','true');T('display-confirm').click();expect(T('display-error')).to_be_visible();T('display-draft').get_by_role('button',name='বাতিল' if bn else 'Cancel').click();assert len(written)==1
    choose('showEmail',str(value).lower());T('display-confirm').click()
   expect(T('display-receipt')).to_be_visible();assert reads==[written[0][0]] and len(written)==(1 if landed else 2) and all(item==written[0] for item in written)
   prior=ctx.request.get(api).json()['data']['fields'];choose('profileVisibility','private')
   cmd={'ownerId':u['id'],'field':'profileVisibility','expected':prior['profileVisibility'],'value':'buyers','acknowledgePreferenceOnly':True};assert ctx.request.patch(api,headers={'Idempotency-Key':str(uuid.uuid4())},data=cmd).status==201
   T('display-confirm').click();expect(T('display-error')).to_be_visible();expect(T('display-profileVisibility')).to_contain_text('ক্রেতা' if bn else 'Buyers');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),w
   state=ctx.request.get(api).json()['data'];assert state['fields']['showEmail']['value']==value and state['fields']['showPhone']['source']=='platform_default';assert not state['effects']['storefrontDirectorySuppression'] and not state['effects']['publicContactPublication']
   summary=ctx.request.get(base+'/api/profile/settings').json()['data']['privacy'];assert summary['profileVisible'] is None and summary['preference']=='buyers'
   T('display-rights').click();expect(T('privacy-sign-in')).to_be_visible();assert conn.execute('select count(*) from privacyRequestFilings where userId=?',(u['id'],)).fetchone()[0]==0
   print('PASS',w,lang,'actual account settings -> privacy preferences, interrupted original/showEmail independently, stale visibility rejected and real request desk remains unfiled.',flush=True)
  finally:ctx.close()
 b.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['supportTickets','orders','payments'])
