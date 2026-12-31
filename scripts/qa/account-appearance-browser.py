"""Real account-vs-browser evidence, one synthetic customer per viewport."""
import json,os,re,sqlite3,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];actors=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-appearance-choice-ui[\w-]*\.sqlite',str(db)) or actors.parent.parent!=Path('/tmp') or not actors.parent.name.startswith('zylod-appearance-ui-'):raise ValueError('Only a disposable local appearance application')
a=json.loads(actors.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,device,landed in [(320,'bn',True),(360,'en',False),(768,'en',True),(1440,'bn',False)]:
  # Full reloads fetch account language; respect the normal rate budget on our shared loopback address.
  if w==768:time.sleep(61)
  u=a[str(w)];other='bn' if device=='en' else 'en';ctx=b.new_context(viewport={'width':w,'height':850})
  ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+'); if(!localStorage.getItem("zylod:device-prefs:v1"))localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':device}))+')')
  p=ctx.new_page();p.set_default_timeout(16000);T=p.get_by_test_id;api=base+'/api/profile/language';record=[];reads=[]
  def intercept(r):
   k=r.request.headers.get('idempotency-key')
   if r.request.method=='PATCH':
    assert k;cmd=r.request.post_data_json;assert cmd['ownerId']==u['id'];record.append((k,cmd))
    if len(record)==1:
     assert cmd['expected']=={'value':'bn','source':'platform_default','revision':0} and cmd['value']==other
     if landed:assert r.fetch().status==201
     return r.abort()
   elif k:assert not r.request.post_data;reads.append(k)
   r.continue_()
  p.route(api,intercept)
  try:
   p.goto(base+'/?page=app-language-settings',wait_until='domcontentloaded');expect(T('appearance-current')).to_contain_text('ডিফল্ট' if device=='bn' else 'Platform default');expect(p.locator('html')).to_have_attribute('lang',device)
   assert not ctx.request.get(api).json()['data']['configured'];assert conn.execute('select count(*) from accountAppearanceFilings where userId=?',(u['id'],)).fetchone()[0]==0
   T('account-choice-'+other).click();T('appearance-review').get_by_role('button',name='বাতিল' if device=='bn' else 'Cancel').click();assert not record
   T('account-choice-'+other).click();T('appearance-confirm').click();expect(T('appearance-pending')).to_be_visible()
   if landed:
    # The original must not be replaced by or automatically reapply over this later choice.
    assert ctx.request.patch(api,data={'language':device}).ok
   p.reload(wait_until='domcontentloaded')
   if not landed:
    expect(T('appearance-retry-original')).to_be_visible();T('appearance-retry-original').click();T('appearance-confirm').click()
   expect(T('appearance-receipt')).to_contain_text('বাংলা' if other=='bn' else 'English');assert reads==[record[0][0]] and len(record)==(1 if landed else 2) and all(item==record[0] for item in record)
   active=device if landed else other;expect(p.locator('html')).to_have_attribute('lang',active);expect(T('appearance-current')).to_contain_text('বাংলা' if active=='bn' else 'English')
   assert p.evaluate('JSON.parse(localStorage.getItem("zylod:device-prefs:v1")).language')==device
   p.goto(base+'/?page=display-settings',wait_until='domcontentloaded');expect(T('account-appearance-theme')).to_be_visible();T('browser-theme-dark').click();expect(T('browser-theme-dark')).to_have_attribute('aria-pressed','true')
   theme=base+'/api/profile/theme';assert not ctx.request.get(theme).json()['data']['configured'];T('account-choice-light').click()
   assert ctx.request.patch(theme,data={'theme':'system'}).ok
   T('appearance-confirm').click();expect(T('appearance-error')).to_be_visible();T('account-choice-light').click();T('appearance-confirm').click();expect(T('appearance-receipt')).to_be_visible();expect(T('browser-theme-dark')).to_have_attribute('aria-pressed','true');assert ctx.request.get(theme).json()['data']['theme']=='light'
   for alias,field in [('currency-settings','language'),('theme-settings','theme'),('language-settings','language')]:
    p.goto(base+'/?page='+alias,wait_until='domcontentloaded');expect(T('account-appearance-'+field)).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),(w,alias)
   assert conn.execute('select profileVisibility from userSettings where userId=?',(u['id'],)).fetchone()[0]=='private'
   print('PASS',w,'browser',device,'account',active,'before/after lost original; 5 real entry points, independent local theme, stale account change rejected; no storefront/payment/provider effects.',flush=True)
  finally:ctx.close()
 b.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['orders','notifications','payments'])
