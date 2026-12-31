"""Bilingual real buyer/driver windows: explicit review, local read-only recovery, no provider."""
import json,os,re,sqlite3,sys
from datetime import datetime,timedelta,timezone
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-delivery-chat-browser-window-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-delivery-chat-browser-'):raise ValueError('Dedicated fresh local appointment fixture required')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
unchanged=lambda:{t:db.execute('select * from '+t).fetchall() for t in ('orders','subOrders','payments','walletTransactions','orderTracking','buyerGoodsReceipts','orderReschedules','notifications')}
before=unchanged()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,commit in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  w=lambda en,ben:ben if bn else en
  order='o-'+str(width);sub='s-'+str(width);api=base+'/api/delivery/orders/'+order+'/windows';counts={'write':0,'read':0};original={}
  def setup(role):
   u=actors[str(width)][role];c=b.new_context(viewport={'width':width,'height':860});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')')
   p=c.new_page();p.set_default_timeout(18000);return c,p
  dctx,d=setup('driver');c,p=setup('buyer')
  def receipt(r):
   if r.request.method=='POST':
    counts['write']+=1;body=r.request.post_data_json;assert body['action']=='book'
    if not original:
     original.update(key=r.request.headers['idempotency-key'],cmd=body)
     if commit:
      ack=r.fetch();assert ack.status==201;original['booking']=ack.json()['data']['id']
     return r.abort()
    assert body==original['cmd'] and r.request.headers['idempotency-key']==original['key']
   elif r.request.headers.get('idempotency-key'):
    counts['read']+=1;assert r.request.method=='GET' and not r.request.post_data and r.request.headers['idempotency-key']==original['key']
   r.continue_()
  try:
   d.goto(base+'/?page=delivery-chat',wait_until='domcontentloaded');d.get_by_role('button',name=w('Shipment appointments','চালানের নির্ধারিত সময়'),exact=True).click()
   expect(d.get_by_role('heading',name=w('Shipment appointment','চালানের নির্ধারিত সময়'),exact=True)).to_be_visible()
   p.goto(base+'/?page=shipping-tracker&orderId='+order,wait_until='domcontentloaded');p.get_by_role('button',name=w('Shipment appointments','চালানের নির্ধারিত সময়'),exact=True).click()
   expect(p.get_by_text(w('No open offers.','খোলা প্রস্তাব নেই।'),exact=True)).to_be_visible()
   now=datetime.now(timezone(timedelta(hours=6)))+timedelta(days=3);a=now.replace(hour=10,minute=15);end=now.replace(hour=11,minute=25)
   def fill(start,finish):
    d.get_by_label(w('Start (Dhaka)','শুরু (ঢাকা)'),exact=True).fill(start.strftime('%Y-%m-%dT%H:%M'));d.get_by_label(w('End (Dhaka)','শেষ (ঢাকা)'),exact=True).fill(finish.strftime('%Y-%m-%dT%H:%M'))
    d.get_by_role('button',name=w('Review new offer','নতুন প্রস্তাব পর্যালোচনা করুন'),exact=True).click()
   fill(a,end);assert db.execute('select count(*) from driverWindowOffers where subOrderId=?',(sub,)).fetchone()[0]==0
   d.get_by_role('button',name=w('Cancel review','পর্যালোচনা বাতিল'),exact=True).click();fill(a,end);d.get_by_role('button',name=w('Confirm reviewed action','পর্যালোচিত কাজ নিশ্চিত করুন'),exact=True).click();expect(d.get_by_role('heading',name=w('Original offer receipt','মূল প্রস্তাবের রসিদ'),exact=True)).to_be_visible()
   p.get_by_role('button',name=w('Refresh windows','সময় হালনাগাদ করুন'),exact=True).click();p.get_by_role('button',name=w('Review this window','এই সময় পর্যালোচনা করুন'),exact=True).click();assert db.execute('select count(*) from buyerWindowBookings where subOrderId=?',(sub,)).fetchone()[0]==0
   c.route(api+'*',receipt);p.get_by_role('button',name=w('Confirm reviewed action','পর্যালোচিত কাজ নিশ্চিত করুন'),exact=True).click();expect(p.get_by_role('button',name=w('Check original filing','মূল নথি যাচাই করুন'),exact=True)).to_be_visible()
   p.reload(wait_until='domcontentloaded');p.get_by_role('button',name=w('Check original filing','মূল নথি যাচাই করুন'),exact=True).click()
   if not commit:p.get_by_role('button',name=w('Retry the original terms','একই শর্ত আবার জমা দিন'),exact=True).click()
   expect(p.get_by_role('heading',name=w('Original booking receipt','মূল বুকিং রসিদ'),exact=True)).to_be_visible();assert counts=={'write':1 if commit else 2,'read':1}
   live=c.request.get(api+'?subOrderId='+sub).json()['data']['currentBooking'];assert live['startsAt']==a.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:00.000Z') and live['externalCarrierConfirmed'] is False
   assert live['feeQuote'] is None and db.execute('select count(*) from buyerWindowBookings where subOrderId=?',(sub,)).fetchone()[0]==1
   fill(a+timedelta(hours=3),end+timedelta(hours=3));d.get_by_role('button',name=w('Confirm reviewed action','পর্যালোচিত কাজ নিশ্চিত করুন'),exact=True).click()
   d.get_by_role('button',name=w('Review withdrawal','প্রত্যাহার পর্যালোচনা করুন'),exact=True).click();d.get_by_role('button',name=w('Confirm reviewed action','পর্যালোচিত কাজ নিশ্চিত করুন'),exact=True).click();expect(d.get_by_text(w('Unaccepted offer withdrawn. No booking changed.','অনুমোদন না পাওয়া প্রস্তাব তুলে নেওয়া হয়েছে। কোনো বুকিং বদলায়নি।'),exact=True)).to_be_visible()
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and d.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   print('PASS',width,'BN' if bn else 'EN','real tracker/driver entry, Dhaka times, reviewed offer/booking, original recovery and unaccepted withdrawal')
  except Exception:print('buyer controls',p.get_by_role('button').all_text_contents()[-12:],'driver controls',d.get_by_role('button').all_text_contents()[-12:]);raise
  finally:c.close();dctx.close()
 b.close()
assert before==unchanged()
