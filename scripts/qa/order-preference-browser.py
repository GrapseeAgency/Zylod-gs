import json,os,re,sqlite3,sys
from datetime import date,timedelta
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-reschedule-original-browser-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-reschedule-original-'):raise ValueError('Dedicated private local browser fixture required')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
financial=lambda:{t:db.execute('select * from '+t).fetchall() for t in ('orders','subOrders','payments','walletTransactions','orderTracking','buyerWindowBookings')}
before=financial()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  w=lambda en,ben:ben if bn else en
  order='o-'+str(width);api=base+'/api/orders/'+order+'/reschedule';note=w('Leave a trolley at the receiving gate.','মাল গ্রহণের গেটে ট্রলি রাখবেন।')+str(width);day=(date.today()+timedelta(days=width%8+4)).isoformat();counts={'post':0,'read':0};old={}
  def setup(key,role):
   u=actors[key];c=browser.new_context(viewport={'width':width,'height':850})
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')');p=c.new_page();p.set_default_timeout(18000);return c,p
  c,p=setup(str(width),'buyer')
  def writer(r):
   if r.request.method!='POST':return r.continue_()
   counts['post']+=1;key=r.request.headers['idempotency-key'];body=r.request.post_data_json
   if not old:
    old.update(key=key,body=body)
    if committed:
     ack=r.fetch();assert ack.status==201,ack.status;old['id']=ack.json()['data']['id']
    return r.abort()
   assert old['key']==key and old['body']==body;r.continue_()
  def lookup(r):
   counts['read']+=1;assert r.request.method=='GET' and not r.request.post_data and r.request.headers['idempotency-key']==old['key'];r.continue_()
  try:
   c.route(api,writer);c.route(api+'/receipt',lookup);p.goto(base+'/?page=reschedule-delivery&orderId='+order,wait_until='domcontentloaded')
   def fill():
    p.locator('#reschedule-date').fill(day);p.locator('input[name=reschedule-window]').nth(1).check();p.locator('#reschedule-instructions').fill(note)
   fill();p.locator('form').filter(has=p.locator('#reschedule-date')).get_by_role('button').click();key=p.get_by_role('button',name=w('Check original preference','মূল পছন্দের নথি যাচাই করুন'),exact=True);expect(key).to_be_visible()
   assert note not in p.evaluate('JSON.stringify(localStorage)')
   p.reload(wait_until='domcontentloaded');key.click()
   if not committed:
    expect(p.locator('#reschedule-instructions')).to_be_enabled();expect(p.locator('#reschedule-instructions')).to_have_value('');fill()
    p.get_by_role('button',name=w('Submit again with the original reference','মূল রেফারেন্স দিয়ে আবার জমা দিন'),exact=True).click()
   got=p.get_by_role('heading',name=w('Original preference receipt','পছন্দের মূল রসিদ'),exact=True);expect(got).to_be_visible();expect(got.locator('..')).to_contain_text(note)
   assert counts=={'post':1 if committed else 2,'read':1};assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   assert db.execute('select count(*) from buyerRescheduleFilings where orderId=?',(order,)).fetchone()[0]==1
   for label in ['open','closed']:
    actor,pg=setup(label,'supplier')
    try:
     if label=='open':
      pg.goto(base+'/?page=notifications',wait_until='domcontentloaded');title='Reschedule request — QA-PREF-'+str(width);target=pg.get_by_text(title,exact=True);expect(target).to_be_visible();assert note not in pg.locator('body').inner_text();target.click();expect(pg).to_have_url(re.compile('page=seller-order-detail'))
     else:pg.goto(base+'/?page=seller-order-detail&orderId='+order,wait_until='domcontentloaded')
     section=pg.get_by_role('heading',name=w('Buyer delivery preferences','ক্রেতার ডেলিভারি পছন্দ'),exact=True).locator('..')
     if label=='open':expect(section).to_contain_text(note)
     else:expect(section).to_contain_text(w('No recorded preference filings addressed to you here.','এখানে আপনাকে পাঠানো কোনো পছন্দের নথি নেই।'));assert note not in pg.locator('body').inner_text()
     assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    finally:actor.close()
   print('PASS',width,'BN' if bn else 'EN','own original after lost acknowledgement', 'already filed' if committed else 'unfiled/explicit retry','and private open-supplier note from actual notice')
  finally:c.close()
 browser.close()
assert before==financial()
