"""Owner review via actual password sign-in, not a fabricated recent-session stamp."""
import json,os,re,sqlite3,sys,time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-data-rights-reviewed-ui[\w-]*\.sqlite',str(db)) or file.parent.parent!=Path('/tmp') or not file.parent.name.startswith('zylod-rights-ui-'):raise ValueError('Local disposable privacy fixture only')
a=json.loads(file.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for n,lang,landed in [(320,'bn',True),(360,'en',False),(768,'bn',False),(1440,'en',True)]:
  if n==768:time.sleep(61)
  u=a[str(n)];ctx=b.new_context(viewport={'width':n,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);ctx.add_init_script('if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+');if(!localStorage.getItem("zylod:device-prefs:v1"))localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  p=ctx.new_page();p.set_default_timeout(18000);T=p.get_by_test_id;api=base+'/api/legal/data-rights';writes=[];reads=[];forbidden=[];kind='deletion' if n in (320,1440) else 'portability';page='data-deletion' if kind=='deletion' else 'data-rights'
  def guard(r):
   if r.method=='DELETE' or r.method not in ('GET','HEAD') and any(x in r.url for x in ['/api/support/contact','/api/profile/account','/api/orders','/api/payments']):forbidden.append(r.url)
  def intercept(r):
   key=r.request.headers.get('idempotency-key')
   if r.request.method=='POST':
    cmd=r.request.post_data_json;assert cmd['ownerId']==u['id'] and cmd['requestType']==kind and cmd['acknowledgeRequestOnly'] is True and cmd['expected']['obligationIndicators']==['nonzero_wallet'];assert key;writes.append((key,cmd))
    if len(writes)==1:
     if landed:assert r.fetch().status==201
     return r.abort()
   elif key:assert r.request.method=='GET' and not r.request.post_data;reads.append(key)
   r.continue_()
  p.on('request',guard);p.route(api,intercept)
  try:
   p.goto(base+'/?page='+page,wait_until='domcontentloaded');expect(T('privacy-sign-in')).to_be_visible();expect(T('privacy-kind-'+kind)).to_be_disabled();expect(T('privacy-context')).to_contain_text('ওয়ালেটে' if lang=='bn' else 'wallet')
   T('privacy-sign-in').click();p.locator('#login-email').fill(u['email']);p.locator('#login-password').fill(u['pw']);p.locator('button[type=submit]').click();expect(T('privacy-kind-'+kind)).to_be_enabled();assert not writes
   T('privacy-kind-'+kind).click();expect(T('privacy-submit')).to_be_disabled();T('privacy-review').get_by_role('button',name='বাতিল' if lang=='bn' else 'Cancel').click();assert not writes
   T('privacy-kind-'+kind).click();T('privacy-agree').check();T('privacy-submit').click();expect(T('privacy-pending')).to_be_visible()
   safe=p.evaluate('Object.entries(localStorage).filter(e=>e[0].startsWith("zylod:privacy-request:")).map(e=>JSON.parse(e[1]))');assert len(safe)==1 and set(safe[0])=={'key','digest'}
   p.reload(wait_until='domcontentloaded')
   if not landed:
    expect(T('privacy-kind-'+kind)).to_be_enabled()
    if page=='data-rights':
     T('privacy-kind-access').click();T('privacy-agree').check();T('privacy-submit').click();expect(T('privacy-error')).to_be_visible();assert len(writes)==1
    T('privacy-kind-'+kind).click();T('privacy-agree').check();T('privacy-submit').click()
   expect(T('privacy-receipt')).to_be_visible();assert reads==[writes[0][0]] and len(writes)==(1 if landed else 2) and all(r==writes[0] for r in writes)
   T('privacy-history').click();expect(T('privacy-ledger').locator('article')).to_have_count(1);T('privacy-legacy').click();expect(T('privacy-ledger').locator('article')).to_have_count(20);T('privacy-more').click();expect(T('privacy-ledger').locator('article')).to_have_count(21);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),n
   T('privacy-thread').click();expect(p.get_by_text('Account data request: '+kind,exact=True).first).to_be_visible();assert conn.execute('select count(*) from supportTickets where userId=?',(u['id'],)).fetchone()[0]==1 and conn.execute('select count(*) from privacyRequestFilings where userId=?',(u['id'],)).fetchone()[0]==1
   assert not forbidden and conn.execute('select accountStatus from users where id=?',(u['id'],)).fetchone()[0]=='active' and conn.execute('select balance from wallets where userId=?',(u['id'],)).fetchone()[0]==2.5
   print('PASS',n,lang,page,kind,'actual re-sign-in and owner return, isolated private ticket, interrupted original/key-only recall, old register 20+1, no erasure/export or financial change.',flush=True)
  finally:ctx.close()
 b.close()
assert conn.execute('select count(*) from payments').fetchone()[0]==0 and conn.execute('select count(*) from orders').fetchone()[0]==0
