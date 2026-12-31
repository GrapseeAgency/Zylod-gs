"""Styled EN/BN shipments. Two actual participant web pages; no third-party network, SMS or chat."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-delivery-chat-browser-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-delivery-chat-browser-'):raise ValueError('Use only a fresh private loopback fixture.')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
snap=lambda:{t:db.execute('select * from '+t).fetchall() for t in ('orders','subOrders','payments','walletTransactions','orderTracking','notifications','messages')}
before=snap()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  actor=actors[str(width)];order='o-'+str(width);sub='s-'+str(width);assignment='a-'+str(width);url=base+'/?page=delivery-chat&orderId='+order+'&subOrderId='+sub;api=base+'/api/delivery/orders/'+order+'/messages'
  w=lambda en,ben:ben if bn else en
  def setup(role):
   u=actor[role];c=b.new_context(viewport={'width':width,'height':840})
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert c.request.get(base+'/api/profile/me').json()['data']['id']==u['id']
   assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')')
   page=c.new_page();page.set_default_timeout(22000);return c,page
  x,p=setup('buyer');y,d=setup('driver');orig={};counts={'writes':0,'reads':0};note=w('I am waiting by the receiving gate.','আমি গুদামের গেটে অপেক্ষা করছি।')+str(width);reply=w('I will use the receiving gate.','আমি গুদামের গেটে যাব।')+str(width)
  def control(r):
   if r.request.method=='POST':
    counts['writes']+=1;key=r.request.headers['idempotency-key']
    if not orig:
     orig.update(key=key,body=r.request.post_data_json)
     if committed:
      ack=r.fetch();assert ack.status==201,ack.text();orig['id']=ack.json()['data']['id']
     return r.abort()
    assert key==orig['key'] and orig['body']==r.request.post_data_json
   elif r.request.headers.get('idempotency-key'):
    assert r.request.method=='GET' and not r.request.post_data and r.request.headers.get('idempotency-key')==orig['key'];counts['reads']+=1
   r.continue_()
  try:
   x.route(api+'*',control);p.goto(url,wait_until='domcontentloaded');d.goto(url,wait_until='domcontentloaded')
   for page in [p,d]:expect(page.get_by_role('heading',name=w('Delivery chat','ডেলিভারি চ্যাট'),exact=True)).to_be_visible();expect(page.locator('#shipment-draft')).to_be_visible()
   expect(p.get_by_text(w('No messages in this assignment.','এই দায়িত্বে কোনো বার্তা নেই।'),exact=True)).to_be_visible()
   assert db.execute('select count(*) from deliveryMessageThreads where subOrderId=?',(sub,)).fetchone()[0]==0
   p.locator('#shipment-draft').fill(note);p.get_by_role('button',name=w('Send message','বার্তা পাঠান'),exact=True).click();expect(p.get_by_role('button',name=w('Check original message','মূল বার্তা যাচাই করুন'),exact=True)).to_be_visible()
   p.reload(wait_until='domcontentloaded');p.get_by_role('button',name=w('Check original message','মূল বার্তা যাচাই করুন'),exact=True).click()
   if committed:expect(p.get_by_text(note,exact=True)).to_be_visible();assert counts=={'writes':1,'reads':1}
   else:
    expect(p.locator('#shipment-draft')).to_be_enabled();expect(p.locator('#shipment-draft')).to_have_value('')
    p.locator('#shipment-draft').fill(note);p.get_by_role('button',name=w('Retry original message','একই বার্তা আবার পাঠান'),exact=True).click()
    expect(p.get_by_text(note,exact=True)).to_be_visible();assert counts=={'writes':2,'reads':1}
   d.get_by_role('button',name=w('Refresh','হালনাগাদ করুন'),exact=True).click();expect(d.get_by_text(note,exact=True)).to_be_visible()
   d.locator('#shipment-draft').fill(reply);d.get_by_role('button',name=w('Send message','বার্তা পাঠান'),exact=True).click();expect(d.get_by_text(reply,exact=True)).to_be_visible()
   p.get_by_role('button',name=w('Refresh','হালনাগাদ করুন'),exact=True).click();expect(p.get_by_text(reply,exact=True)).to_be_visible()
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and d.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   assert db.execute('select count(*) from deliveryThreadMessages m join deliveryMessageThreads t on m.threadId=t.id where t.subOrderId=?',(sub,)).fetchone()[0]==2
   print('PASS',width,'BN' if bn else 'EN','original confirmed' if committed else 'empty read and explicit same-key retry','and real two-sided reply')
  except Exception:print('chat controls',p.get_by_role('button').all_text_contents()[-13:]);raise
  finally:x.close();y.close()
 b.close()
assert before==snap()
