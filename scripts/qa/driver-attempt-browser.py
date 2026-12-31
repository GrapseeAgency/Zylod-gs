"""Check actual buyer and assigned driver report journeys at four widths. Dedicated local fixture only."""
import json,os,re,sqlite3,sys
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-delivery-chat-browser-attempt-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-delivery-chat-browser-'):raise ValueError('Dedicated local report fixture only')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
steady=lambda:{t:db.execute('select * from '+t).fetchall() for t in ('orders','subOrders','payments','walletTransactions','orderTracking','buyerGoodsReceipts','orderReschedules','notifications')}
before=steady()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  w=lambda a,b:b if bn else a
  sub='s-'+str(width);order='o-'+str(width);api=base+'/api/delivery/orders/'+order+'/attempts';counts={'write':0,'read':0};orig={}
  instant=datetime.now(timezone.utc).replace(second=0,microsecond=0)-timedelta(minutes=2)
  def setup(role):
   u=actors[str(width)][role];ctx=b.new_context(viewport={'width':width,'height':860})
   ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')');p=ctx.new_page();p.set_default_timeout(16000);return ctx,p
  driver,d=setup('driver');buyer,p=setup('buyer')
  def ack(r):
   if r.request.method=='POST':
    counts['write']+=1;k=r.request.headers['idempotency-key'];terms=r.request.post_data_json
    assert terms['subOrderId']==sub and terms['expectedAssignmentId']=='a-'+str(width) and terms['reason']=='receiving_site_closed' and terms['attemptedAt']==instant.isoformat().replace('+00:00','.000Z')
    if not orig:
     orig.update(key=k,terms=terms)
     if committed:
      result=r.fetch();assert result.status==201;orig['id']=result.json()['data']['id']
     return r.abort()
    assert k==orig['key'] and terms==orig['terms']
   elif r.request.headers.get('idempotency-key'):
    counts['read']+=1;assert r.request.method=='GET' and not r.request.post_data and r.request.headers['idempotency-key']==orig['key']
   r.continue_()
  try:
   driver.route(api+'*',ack)
   d.goto(base+'/?page=delivery-chat',wait_until='domcontentloaded');d.get_by_role('button',name=w('Attempt reports','চেষ্টার প্রতিবেদন'),exact=True).click();expect(d.get_by_role('heading',name=w('Report an actual missed attempt','প্রকৃত ব্যর্থ চেষ্টার প্রতিবেদন দিন'),exact=True)).to_be_visible()
   p.goto(base+'/?page=shipping-tracker&orderId='+order,wait_until='domcontentloaded');p.get_by_role('button',name=w('Attempt reports','চেষ্টার প্রতিবেদন'),exact=True).click();expect(p.get_by_text(w('No unsuccessful attempt is recorded here.','এখানে ব্যর্থ চেষ্টার কোনো নথি নেই।'),exact=True)).to_be_visible();expect(p.locator('input[type=datetime-local]')).to_have_count(0)
   d.get_by_role('combobox',name=w('Reason','কারণ'),exact=True).select_option('receiving_site_closed');d.locator('input[type=datetime-local]').fill(instant.astimezone(timezone(timedelta(hours=6))).strftime('%Y-%m-%dT%H:%M'))
   btn=lambda page,en,bn:page.get_by_role('button',name=w(en,bn),exact=True)
   btn(d,'Review report','প্রতিবেদন পর্যালোচনা করুন').click();expect(d.get_by_role('heading',name=w('Review driver report','চালকের প্রতিবেদন পর্যালোচনা'),exact=True)).to_be_visible()
   assert counts['write']==0;btn(d,'Cancel review','পর্যালোচনা বাতিল').click();btn(d,'Review report','প্রতিবেদন পর্যালোচনা করুন').click();btn(d,'Confirm attempt report','চেষ্টার প্রতিবেদন নিশ্চিত করুন').click()
   check=btn(d,'Check original report','মূল প্রতিবেদন যাচাই করুন');expect(check).to_be_visible();d.reload(wait_until='domcontentloaded');check.click()
   if not committed:btn(d,'Retry original report','মূল প্রতিবেদন আবার জমা দিন').click()
   expect(d.get_by_role('heading',name=w('Original attempt receipt','চেষ্টার মূল রসিদ'),exact=True)).to_be_visible();assert counts=={'read':1,'write':1 if committed else 2}
   btn(p,'Refresh reports','প্রতিবেদন হালনাগাদ করুন').click();expect(p.get_by_role('heading',name=w('Receiving site closed','মাল গ্রহণের স্থান বন্ধ'),exact=True)).to_be_visible();expect(p.get_by_text(w('Attempt time reported by driver','চালকের দেওয়া চেষ্টার সময়'),exact=False)).to_be_visible();expect(p.get_by_text(w('Report recorded','প্রতিবেদন নথিভুক্ত'),exact=False).first).to_be_visible()
   assert db.execute('select count(*) from driverShipmentAttempts where subOrderId=?',(sub,)).fetchone()[0]==1
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and d.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   with p.expect_response(lambda r:'/windows?' in r.url and ('subOrderId='+sub) in r.url and r.request.method=='GET') as windows:btn(p,'View shipment appointments','চালানের নির্ধারিত সময় দেখুন').click()
   assert windows.value.status==200 and not windows.value.json()['data']['offers'];print('PASS',width,'BN' if bn else 'EN','actual assigned report, reviewed Dhaka instant vs filed time, exact recovery, buyer read and separate empty appointments.')
  finally:driver.close();buyer.close()
 b.close()
assert steady()==before
