"""Buyer records a preference on one fixture shipment, not a collection booking."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-collection-ui-offers[\w-]*\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-collection-ui-'):raise ValueError('Disposable two-party fixture required')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
steady=lambda:{t:db.execute('select * from '+t+' order by rowid').fetchall() for t in ['orders','subOrders','orderTracking','deliveryAssignments','payments','walletTransactions','warehouseLocations','warehouseSkuLocationStocks','buyerGoodsReceipts','orderReschedules','notifications']};before=steady()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  w=lambda a,b:b if bn else a;sub='s-'+str(width);order='o-'+str(width);api=base+'/api/orders/'+order+'/pickup-points';name=lambda n:'Public location '+str(width)+'-'+str(n);counts={'write':0,'read':0};orig={}
  def setup(role):
   u=actors[str(width)][role];ctx=b.new_context(viewport={'width':width,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')');p=ctx.new_page();p.set_default_timeout(17000);return ctx,p
  supplier,s=setup('supplier');buyer,p=setup('buyer');btn=lambda pg,en,bn:pg.get_by_role('button',name=w(en,bn),exact=True)
  def ack(r):
   if r.request.method=='POST':
    counts['write']+=1;k=r.request.headers['idempotency-key'];terms=r.request.post_data_json
    if not orig:
     orig.update(key=k,terms=terms)
     if committed:
      x=r.fetch();assert x.status==201,x.text();orig['id']=x.json()['data']['id']
     return r.abort()
    if terms['pointId']==orig['terms']['pointId']:assert k==orig['key'] and terms==orig['terms']
   elif r.request.headers.get('idempotency-key'):
    counts['read']+=1;assert r.request.method=='GET' and r.request.headers['idempotency-key']==orig['key']
   r.continue_()
  try:
   buyer.route(api+'*',ack);s.goto(base+'/?page=seller-order-detail&orderId='+order+'&subOrderId='+sub,wait_until='domcontentloaded');s.locator('[data-ship-detail-id="'+sub+'"]').get_by_role('button',name=w('Shipment collection offers','চালানের সংগ্রহ কেন্দ্র প্রস্তাব'),exact=True).click()
   p.goto(base+'/?page=shipping-tracker&orderId='+order,wait_until='domcontentloaded');choices=btn(p,'Collection preferences','সংগ্রহের পছন্দ');expect(choices).to_have_count(2);chosen=None
   for i in range(2):
    choices.nth(i).click();head=p.get_by_role('heading',name=w('Shipment collection preferences','চালানের সংগ্রহের পছন্দ'));expect(head).to_be_visible()
    if 'subOrderId='+sub in p.url:chosen=i;break
    btn(p,'Back','ফিরে যান').first.click()
   assert chosen is not None,p.url
   expect(p.get_by_text(w('No current point is offered for this shipment.','এই চালানের জন্য বর্তমানে কোনো কেন্দ্রের প্রস্তাব নেই।'),exact=True)).to_be_visible()
   def inspect(n):
    s.get_by_role('button',name=w('Inspect shipment offer','চালানের প্রস্তাব যাচাই')+': '+name(n),exact=True).click()
   def offer(n):
    inspect(n);btn(s,'Review offering this point','কেন্দ্র প্রস্তাবের পর্যালোচনা').click();btn(s,'Cancel offer review','প্রস্তাব পর্যালোচনা বাতিল').click();btn(s,'Review offering this point','কেন্দ্র প্রস্তাবের পর্যালোচনা').click();btn(s,'Confirm shipment offer','চালানের প্রস্তাব নিশ্চিত করুন').click();expect(s.get_by_text(w('This exact point was offered for this shipment.','এই চালানের জন্য ঠিক এই কেন্দ্রের প্রস্তাব নথিভুক্ত হয়েছে।'),exact=True)).to_be_visible()
   def choose(n):
    btn(p,'Refresh shipment choices','চালানের পছন্দ হালনাগাদ করুন').click();p.get_by_role('listitem').filter(has=p.get_by_role('heading',name=name(n),exact=True)).get_by_role('button',name=w('Review this preference','এই পছন্দ পর্যালোচনা'),exact=True).click();expect(p.get_by_role('heading',name=w('Review collection preference','সংগ্রহের পছন্দ পর্যালোচনা'),exact=True)).to_be_visible()
   offer(1);choose(1);btn(p,'Cancel review','পর্যালোচনা বাতিল').click();assert counts['write']==0;choose(1);btn(p,'File this preference','এই পছন্দ জমা দিন').click();check=btn(p,'Check original preference','মূল পছন্দ যাচাই করুন');expect(check).to_be_visible();assert 'Dock 1' not in p.evaluate('JSON.stringify(localStorage)');p.reload(wait_until='domcontentloaded');check.click()
   if not committed:btn(p,'Retry exact preference','একই পছন্দ আবার জমা দিন').click()
   expect(p.get_by_role('heading',name=w('Original preference receipt','পছন্দের মূল রসিদ'))).to_be_visible();assert counts=={'write':1 if committed else 2,'read':1}
   offer(2);choose(2);btn(p,'File this preference','এই পছন্দ জমা দিন').click();expect(p.get_by_role('heading',name=w('Original preference receipt','পছন্দের মূল রসিদ'))).to_be_visible()
   rows=db.execute('select id,pointId,replacesSelectionId,pointSnapshot from buyerPickupSelections where subOrderId=? order by filedAt,id',(sub,)).fetchall();assert len(rows)==2 and rows[1][2]==rows[0][0] and rows[0][2] is None
   inspect(2);btn(s,'Review withdrawing offer','প্রস্তাব প্রত্যাহার পর্যালোচনা').click();btn(s,'Confirm removing offer','প্রস্তাব প্রত্যাহার নিশ্চিত করুন').click();expect(s.get_by_text(w('Offer withdrawn from this shipment.','এই চালানের প্রস্তাব প্রত্যাহার হয়েছে।'),exact=True)).to_be_visible()
   btn(p,'Refresh shipment choices','চালানের পছন্দ হালনাগাদ করুন').click();expect(p.get_by_text(w('The previously selected revision is no longer offered.','আগের নির্বাচিত সংশোধনের প্রস্তাব আর নেই।'),exact=True)).to_be_visible();btn(p,'Read preference history','পছন্দের ইতিহাস দেখুন').click();expect(p.get_by_role('heading',name=w('Original filed preferences','জমা দেওয়া মূল পছন্দ'))).to_be_visible()
   assert all(json.loads(x[3])['publicAddress'].startswith('Dock') for x in rows)
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and s.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert not db.execute('select id from buyerPickupSelections where subOrderId=?',('sibling-'+str(width),)).fetchone()
   print('PASS',width,w('EN','BN'),': two real supplier offers, buyer original recovery, replacement and withdrawn offer with original retained, scoped sibling and no booking.')
  finally:supplier.close();buyer.close()
 b.close()
assert steady()==before
