"""Owner's private service feedback and physical receiving, with a synthetic held escrow that must not move."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();f=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-receiving-web-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-receiving-web-'):raise ValueError('Dedicated loopback only')
a=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
snapshot=lambda:{t:db.execute('select * from '+t+' order by rowid').fetchall() for t in ('orders','subOrders','orderItems','payments','walletTransactions','wallets','escrowAccounts','products','reviews','orderTracking','notifications')};before=snapshot()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY']);admin=pw.request.new_context(base_url=base,extra_http_headers={'Authorization':'Bearer '+a['admin']['token']})
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  u=a[str(width)];sub='s'+str(width);order='o'+str(width);sibling='sibling'+str(width);prefix=base+'/api/orders/'+order;feedback=prefix+'/service-feedback';goods=prefix+'/goods-receipts';private='Private text just for owner '+str(width);w=lambda x,y:y if bn else x;refs={};counts={}
  def ack(route):
   req=route.request;k=req.headers.get('idempotency-key');kind=urlsplit(req.url).path.split('/')[-1]
   if req.method=='POST':
    assert k;idx=counts.setdefault(kind,{'post':0,'get':0});idx['post']+=1
    if kind not in refs:
     refs[kind]={'key':k,'body':req.post_data_json}
     if committed:response=route.fetch();assert response.status==201,response.text()
     return route.abort()
    if k==refs[kind]['key']:assert req.post_data_json==refs[kind]['body']
   elif k:assert req.method=='GET' and k==refs[kind]['key'] and not req.post_data;counts[kind]['get']+=1
   route.continue_()
  with b.new_context(viewport={'width':width,'height':870}) as ctx:
   ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.route(feedback+'*',ack);ctx.route(goods+'*',ack);ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+')')
   p=ctx.new_page();p.set_default_timeout(16000);button=lambda x,y:p.get_by_role('button',name=w(x,y),exact=True)
   def enter(s,action):
    p.goto(base+'/?page=delivery-confirmation&orderId='+order,wait_until='domcontentloaded');root=p.locator('[data-delivery-shipment-id="'+s+'"]');root.get_by_role('button',name=w(*action),exact=True).click()
   acts=('Private shipment feedback','চালানের ব্যক্তিগত মতামত');actg=('Record physical goods count','পণ্যের প্রকৃত পরিমাণ নথিভুক্ত করুন')
   enter(sibling,acts);expect(p.get_by_text(w('This shipment is not recorded as delivered. No feedback can be filed.','এই চালানের ডেলিভারি নথিভুক্ত নেই। মতামত জমা দেওয়া যাবে না।'),exact=True)).to_be_visible();enter(sub,acts)
   def rate():
    p.get_by_role('combobox',name=w('Delivery service','ডেলিভারি সেবা'),exact=True).select_option('3');p.get_by_role('combobox',name=w('Supplier service','সরবরাহকারীর সেবা'),exact=True).select_option('4');p.get_by_role('textbox',name=w('Private comment','ব্যক্তিগত মন্তব্য'),exact=True).fill(private);button('Review private feedback','ব্যক্তিগত মতামত পর্যালোচনা').click()
   rate();button('Back to editing','সম্পাদনায় ফিরুন').click();rate();assert 'service-feedback' not in counts;button('File private feedback','ব্যক্তিগত মতামত জমা দিন').click();check=button('Check original filing','মূল নথি যাচাই করুন');expect(check).to_be_visible();assert private not in p.evaluate('JSON.stringify(localStorage)');p.reload(wait_until='domcontentloaded');check.click()
   if not committed:rate();button('File private feedback','ব্যক্তিগত মতামত জমা দিন').click()
   expect(p.get_by_role('heading',name=w('Private feedback receipt','ব্যক্তিগত মতামতের রসিদ'),exact=True)).to_be_visible();expect(p.get_by_text(private,exact=True)).to_be_visible()
   row=db.execute('select id,deliveryRating,supplierRating,productQualityRating,comment from orderServiceFeedback where subOrderId=?',(sub,)).fetchone();assert row[1:]==(3,4,None,private);assert counts['service-feedback']=={'get':1,'post':1 if committed else 2}
   assert admin.patch('/api/admin/order-service-feedback/'+row[0],data={'expectedStatus':'pending','decision':'reviewed'}).ok;button('Refresh feedback','মতামত হালনাগাদ করুন').click();expect(p.get_by_text(w('Current moderation status: Reviewed','বর্তমান পর্যালোচনার অবস্থা: পর্যালোচিত'),exact=True)).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   enter(sibling,actg);expect(p.get_by_text(w('This shipment is not recorded as delivered.','এই চালান ডেলিভারি হয়েছে বলে নথিভুক্ত নেই।'),exact=True)).to_be_visible();enter(sub,actg)
   fields=lambda pid:p.get_by_role('textbox',name=w('Cumulative physical count','মোট প্রকৃত প্রাপ্ত পরিমাণ')+': '+sub+'-'+pid,exact=True)
   def counts_form(cloth,trim):
    fields('cloth').fill(cloth);fields('trim').fill(trim);button('Review physical counts','প্রকৃত পরিমাণ পর্যালোচনা').click()
   expect(p.get_by_role('heading',name='Original cloth',exact=True)).to_be_visible();assert 'Changed current listing' not in p.locator('body').inner_text();counts_form('1.001','0');expect(p.get_by_role('alert').filter(has_text=w('Enter a valid cumulative count','প্রতিটি মূল লটের জন্য'))).to_be_visible();assert 'goods-receipts' not in counts
   c=w('1.25','১.২৫');z=w('0','০');counts_form(c,z);filebtn=button('File physical count','প্রকৃত পরিমাণ জমা দিন');expect(filebtn).to_be_disabled();button('Back to editing','সম্পাদনায় ফিরুন').click();counts_form(c,z);p.get_by_role('checkbox').check();filebtn.click();expect(check).to_be_visible();p.reload(wait_until='domcontentloaded');check.click()
   if not committed:counts_form(c,z);p.get_by_role('checkbox').check();filebtn.click()
   expect(p.get_by_role('heading',name=w('Original count receipt','প্রকৃত পরিমাণের মূল রসিদ'),exact=True)).to_be_visible();expect(fields('cloth')).to_be_visible();assert counts['goods-receipts']=={'get':1,'post':1 if committed else 2}
   counts_form('2.25','1.5');p.get_by_role('checkbox').check();filebtn.click();expect(p.get_by_text(w('All original quantities have already been recorded.','সমস্ত মূল পরিমাণ ইতিমধ্যে নথিভুক্ত হয়েছে।'),exact=True)).to_be_visible();p.get_by_role('textbox',name=re.compile(w('Original receipt sequence','মূল রসিদের ক্রম'))).fill(w('1','১'));button('Read original sequence','মূল ক্রমের রসিদ পড়ুন').click();expect(p.get_by_role('heading',name=w('Selected historical receipt','নির্বাচিত পুরোনো রসিদ'))).to_be_visible()
   rows=db.execute('select measurementJson from buyerGoodsReceipts where subOrderId=? order by sequence',(sub,)).fetchall();assert len(rows)==2;rr=[[i for i in json.loads(v[0]) if i['orderItemId']==sub+'-cloth'][0] for v in rows];assert rr[0]['purchaseBasis']['bundleSize']==1.125 and [r['newlyReceived'] for r in rr]==[1.25,1] and rr[1]['receivedQuantity']==2.25
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');print('PASS',width,w('EN','BN'),': private service rating, optional quality withheld, actual moderation; 1.25 then 2.25 cumulative original 1.125 kg bundles, rejected thousandth, immutable recovery and first receipt after second count; no public reviews/escrow writes.')
 b.close()
assert snapshot()==before
