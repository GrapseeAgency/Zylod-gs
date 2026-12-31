"""Use real scoped preference APIs throughout. No OS permission request, notification delivery, email, or newsletter action."""
import json,os,re,sqlite3,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-notice-ui-[\w-]+\.sqlite',str(db)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-notice-ui-'):raise ValueError('Disposable local preference fixture only')
a=json.loads(f.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);api=base+'/api/notifications/preferences'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  # Each full reload reads the account language. These four synthetic customers share a
  # loopback address and its genuine 30/minute budget; do not override that limit.
  if w==768:time.sleep(61)
  u=a[str(w)];ctx=b.new_context(viewport={'width':w,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
  ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+')')
  p=ctx.new_page();p.set_default_timeout(18000);T=p.get_by_test_id;rr=lambda en,bnval:bnval if bn else en;written=[];reads=[];forbidden=[]
  p.on('request',lambda r:forbidden.append(r.url) if r.method!='GET' and any(x in r.url for x in ['/api/notifications/push-token','/api/notifications/evaluate-alerts','/api/newsletter','/api/profile/notifications']) else None)
  def intercept(r):
   k=r.request.headers.get('idempotency-key')
   if r.request.method=='PATCH':
    cmd=r.request.post_data_json;written.append((k,cmd));assert cmd['ownerId']==u['id'] and len(cmd['changes'])==1
    if len(written)==1:
     assert cmd['promotionDecisions']=={'pushPromotions':'opt_in'}
     if landed:
      got=r.fetch();assert got.status==201,got.text()
     return r.abort()
   elif k:assert r.request.method=='GET' and not r.request.post_data;reads.append(k)
   r.continue_()
  p.route(api,intercept)
  def edit(name):T('pref-'+name).get_by_role('button').click()
  def promo():
   edit('pushPromotions');T('notice-value').select_option('true');T('notice-review').click();expect(T('notice-submit')).to_be_disabled();T('notice-promo-decision').check()
  try:
   p.goto(base+'/?page=promo-preferences',wait_until='domcontentloaded');expect(T('notice-editor')).to_have_attribute('lang','bn' if bn else 'en');expect(T('pref-pushPromotions')).to_contain_text(rr('Platform default','প্ল্যাটফর্মের ডিফল্ট') if w in [320,768] else rr('Older account record','আগের অ্যাকাউন্ট রেকর্ড'))
   before=conn.execute('select count(*) from notificationPreferences where userId=?',(u['id'],)).fetchone()[0];assert before==(0 if w in [320,768] else 1)
   promo();T('notice-back').click();p.get_by_role('button',name=rr('Cancel','বাতিল'),exact=True).click();assert not written;promo();T('notice-submit').click();expect(T('notice-pending')).to_be_visible()
   store=p.evaluate("Object.entries(localStorage).filter(x=>x[0].startsWith('zylod:notice-choice:')).map(x=>JSON.parse(x[1]))");assert len(store)==1 and set(store[0])=={'key','digest'}
   p.reload(wait_until='domcontentloaded')
   if not landed:
    expect(T('notice-forget')).to_be_visible();edit('inAppPromotions');T('notice-value').select_option('true');T('notice-review').click();expect(T('notice-error')).to_be_visible();expect(T('notice-terms')).to_have_count(0);p.get_by_role('button',name=rr('Cancel','বাতিল'),exact=True).click();promo();T('notice-submit').click()
   expect(T('notice-receipt')).to_be_visible();assert reads==[written[0][0]] and len(written)==(1 if landed else 2);assert all(x==written[0] for x in written)
   state=ctx.request.get(api).json()['data']['fields'];assert state['pushPromotions']['value'] and not state['inAppPromotions']['value'] and not state['emailPromotions']['value']
   p.goto(base+'/?page=notification-quiet-hours',wait_until='domcontentloaded');edit('quietHours');T('notice-quiet-enabled').check();T('notice-review').click();expect(T('notice-error')).to_be_visible();T('notice-start').fill('22:30');T('notice-end').fill('06:15');T('notice-zone').select_option('Asia/Dhaka');T('notice-review').click();T('notice-submit').click();expect(T('notice-receipt')).to_contain_text('22:30');assert written[-1][1]['promotionDecisions']=={}
   p.goto(base+'/?page=notification-sound-settings',wait_until='domcontentloaded');edit('notificationSound');T('notice-value').select_option('silent');T('notice-review').click()
   old=ctx.request.get(api).json()['data']['fields']['notificationSound'];other={'ownerId':u['id'],'changes':{'notificationSound':{'expected':old,'value':'chime'}},'promotionDecisions':{}}
   assert ctx.request.patch(api,headers={'Idempotency-Key':str(uuid.uuid4())},data=other).status==201;T('notice-submit').click();expect(T('notice-error')).to_be_visible();expect(T('pref-notificationSound')).to_contain_text(rr('Chime','ঘণ্টাধ্বনি'));assert ctx.request.get(api,headers={'Idempotency-Key':written[0][0]}).json()['data']['results']['pushPromotions']['value']
   aliases={'order-status-subscriptions':'pushOrderUpdates','delivery-tracking-alerts':'emailDelivery','notification-muted':'quietHours','push-notification-per-channel':'pushSystem','email-preferences':'emailOrderUpdates','push-notification-settings':'pushChat','notification-preferences':'inAppPromotions','notification-preferences-page':'quietHours'}
   for alias,k in aliases.items():
    p.goto(base+'/?page='+alias,wait_until='domcontentloaded');expect(T('pref-'+k)).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),(w,alias)
   p.goto(base+'/?page=account-settings',wait_until='domcontentloaded');expect(p.locator('html')).to_have_attribute('lang','bn' if bn else 'en');p.locator('main').get_by_role('button',name=rr('Notifications','বিজ্ঞপ্তি'),exact=True).click();T('account-notice-settings').click();expect(T('pref-inAppPromotions')).to_be_visible()
   assert not forbidden;assert conn.execute('select count(*) from notificationPreferenceFilings where userId=?',(u['id'],)).fetchone()[0]==3;print('PASS',w,'BN' if bn else 'EN','actual aliases plus separate promotional review and original recall, explicit overnight interval, stale sound refusal; no provider/device/marketing send.')
  finally:ctx.close()
 b.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['newsletterSubscribers','notifications','pushTokens','orders','payments'])
