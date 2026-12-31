import json,os,re,sqlite3,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];fixture=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-contact-handles-reviewed-ui[\w-]*\.sqlite',str(db)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-handle-editor-'):raise ValueError('Disposable local contact fixture only')
a=json.loads(fixture.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);api=base+'/api/profile/linked-accounts';filing=api+'/filings'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  if w==768:time.sleep(61)
  lang='bn' if bn else 'en';u=a[str(w)];ctx=b.new_context(viewport={'width':w,'height':850});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);ctx.add_init_script('if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  allwrites=[];reads=[];forbidden=[];p=ctx.new_page();p.set_default_timeout(20000);T=p.get_by_test_id
  p.on('request',lambda r:forbidden.append(r.url) if re.search(r'/(connect|disconnect|auth/google|auth/facebook)(?:$|\?)',urlsplit(r.url).path) else None)
  def intercept(r):
   k=r.request.headers.get('idempotency-key');assert k
   if r.request.method=='GET':reads.append(k);assert not r.request.post_data
   else:
    c=r.request.post_data_json;assert c['ownerId']==u['id'] and c['acknowledgeContactOnly'];allwrites.append((k,c))
    if len(allwrites)==1:
     if landed:assert r.fetch().status==201
     return r.abort()
   r.continue_()
  p.route(filing,intercept)
  def add(s):
   T('handle-provider').select_option('whatsapp');T('handle-input').fill(s);T('handle-add').click();expect(T('handle-confirm')).to_be_disabled();T('handle-ack').check()
  try:
   p.goto(base+'/?page=account-settings',wait_until='domcontentloaded');expect(p.locator('html')).to_have_attribute('lang',lang);p.locator('main').get_by_role('button',name='গোপনীয়তা' if bn else 'Privacy',exact=True).click();T('account-saved-handles').click();expect(T('handle-provider-gate')).to_be_visible()
   old=T('handle-row').filter(has_text='legacy-no-id-'+str(w));expect(old.get_by_test_id('handle-remove')).to_be_disabled();expect(old).to_contain_text('তারিখ নেই' if bn else 'date not recorded');known=T('handle-row').filter(has_text='self-declared-'+str(w));known.get_by_test_id('handle-remove').click();T('handle-cancel').click();assert not allwrites
   label='synthetic-contact-'+str(w);add(label);T('handle-confirm').click();expect(T('handle-pending')).to_be_visible();pointers=p.evaluate('Object.entries(localStorage).filter(e=>e[0].startsWith("zylod:contact-handle-original:")).map(e=>JSON.parse(e[1]))');assert len(pointers)==1 and set(pointers[0])=={'key','digest'}
   p.reload(wait_until='domcontentloaded')
   if not landed:
    expect(T('handle-forget')).to_be_visible();add(label+'-different');T('handle-confirm').click();expect(T('handle-error')).to_be_visible();T('handle-cancel').click();assert len(allwrites)==1;add(label);T('handle-confirm').click()
   expect(T('handle-original')).to_be_visible();assert all(x==allwrites[0] for x in allwrites);assert len(allwrites)==(1 if landed else 2) and reads==[allwrites[0][0]];expect(T('handle-row').filter(has_text=label)).to_be_visible()
   known.get_by_test_id('handle-remove').click();current=ctx.request.get(api).json()['data'];external=ctx.request.post(filing,headers={'Idempotency-Key':str(uuid.uuid4())},data={'ownerId':u['id'],'expected':current['basis'],'action':'add','provider':'facebook','handle':'other-device','acknowledgeContactOnly':True});assert external.status==201
   T('handle-ack').check();T('handle-confirm').click();expect(T('handle-error')).to_be_visible();expect(known).to_be_visible();known.get_by_test_id('handle-remove').click();T('handle-ack').check();T('handle-confirm').click();expect(T('handle-original')).to_contain_text('সরানো' if bn else 'removed');expect(known).to_have_count(0)
   refreshed=ctx.request.get(api).json()['data'];assert refreshed['unreadableEntryCount']==1 and refreshed['remainingCapacity']==1;historic=ctx.request.get(filing,headers={'Idempotency-Key':allwrites[0][0]}).json()['data'];assert historic['action']=='add' and historic['effects']['providerSignInLinked']==False;assert not forbidden and p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert not json.loads(conn.execute('select linkedAccounts from userSettings where userId=?',(u['id'],)).fetchone()[0])[0].get('id');assert conn.execute('select count(*) from contactHandleFilings where userId=?',(u['id'],)).fetchone()[0]==3
   print('PASS',w,lang,'account settings to contact editor, true undated/unremovable historical row, immutable interrupted add, stale removal by another device, actual explicit removal and no provider writes.',flush=True)
  finally:ctx.close()
 b.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['orders','payments','supportTickets'])
