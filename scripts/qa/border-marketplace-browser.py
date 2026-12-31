"""Operator-free marketplace data and honest absence of carrier/authority evidence. Only synthetic local rows."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();f=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-border-evidence-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-border-evidence-'):raise ValueError('Fresh fixture only')
a=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True);root='/api/orders/o/shipment-records'
steady=lambda:{t:db.execute('select * from '+t+' order by rowid').fetchall() for t in ('orders','subOrders','orderTracking','payments','walletTransactions','notifications','rfqRequests','supportTickets','legalDocuments')};before=steady()
with sync_playwright() as pw:
 for who,count in [('buy',26),('ops',26),('north',13),('south',13)]:
  api=pw.request.new_context(base_url=base,extra_http_headers={'Authorization':'Bearer '+a[who]['token']});cursor=None;all=[]
  while True:
   r=api.get(root,params={'limit':'7',**({'cursor':cursor} if cursor else {})});assert r.status==200 and 'no-store' in r.headers['cache-control'],(r.status,r.text()[:200]);v=r.json()['data'];assert v['kind']=='shipment_list';all+=v['items'];cursor=v['nextCursor']
   if not cursor:break
  assert len({s['id'] for s in all})==count
  if who in ['north','south']:assert all and {s['supplier']['id'] for s in all}=={'p'+who}
  for l in all:assert l['source']=='marketplace_shipment_record' and l['carrierVerified'] is False
  first=api.get(root,params={'subOrderId':all[0]['id'],'limit':'5'}).json()['data'];assert first['shipment']['id']==all[0]['id'];ev=first['internationalEvidence'];assert ev['officialDocuments'] is None and ev['assessedDuties'] is None and ev['customsDecision'] is None and ev['carrierVerifiedEvents'] is None and ev['internationalConsignment'] is None and not ev['canBookCarrier'] and not ev['acceptsCustomsUploads']
  api.dispose()
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  u=a['buy'];w=lambda e,b:b if bn else e
  with b.new_context(viewport={'width':width,'height':870}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok;c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'buyer'},'token':u['token']}}))+')')
   p=c.new_page();p.set_default_timeout(17000);button=lambda en,bn:p.get_by_role('button',name=w(en,bn),exact=True)
   p.goto(base+'/?page=import-export-tracker&orderId=o',wait_until='domcontentloaded');expand=button('More shipments','আরও চালান');expand.click();expand.click();expect(p.get_by_role('button',name=re.compile('^'+w('Open shipment record','চালান নথি খুলুন')+': '))).to_have_count(26)
   button('Open shipment record: leg-25','চালান নথি খুলুন: leg-25').click();expect(p.get_by_text('MARKETPLACE-ONLY-17',exact=True)).to_be_visible();expect(p.get_by_role('heading',name=w('Ordinary platform milestones','প্ল্যাটফর্মে নথিভুক্ত সাধারণ ঘটনা'))).to_be_visible()
   old=button('Earlier milestones','আগের ঘটনা');scope=base+root+'?**cursor=*';p.route(scope,lambda r:r.abort(),times=1);old.click();expect(p.get_by_role('alert').filter(has_text=w('Earlier records could not be loaded.','আগের নথি লোড হয়নি।'))).to_be_visible()
   while old.count():old.click();p.wait_for_function("!Array.from(document.querySelectorAll('button')).filter(b=>b.textContent===('"+w('Earlier milestones','আগের ঘটনা')+"')).some(b=>b.disabled)")
   times=p.locator('main time');expect(times).to_have_count(54);expect(p.get_by_text(w('Other recorded status','অন্য নথিভুক্ত অবস্থা'),exact=True)).to_be_visible()
   for kind,label,bengali in [('customs','Customs evidence','শুল্কসংক্রান্ত প্রমাণ'),('freight','Freight tracking records','মাল পরিবহনের নথি'),('inquiry','International shipping inquiries','আন্তর্জাতিক পরিবহনের জিজ্ঞাসা')]:
    button(label,bengali).click();expect(p.get_by_role('heading',name=w(label,bengali),exact=True).first).to_be_visible();expect(p.get_by_text('MARKETPLACE-ONLY-17',exact=True)).to_be_visible();assert 'subOrderId=leg-25' in p.url
    if kind=='customs':expect(p.get_by_role('heading',name=w('Customs source not connected','শুল্ক কর্তৃপক্ষের তথ্যসংযোগ নেই'))).to_be_visible()
    body=p.locator('body').inner_text();assert not any(s in body for s in ['EXW/FOB/CIF','Private fixture free text','Irrelevant sample address','legacy_operator_note']);expect(p.locator('input[type=file]')).to_have_count(0);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   button('Read published shipping policy','প্রকাশিত পরিবহন নীতি পড়ুন').click();expect(p.get_by_text(w('No shipping policy document is published here.','এখানে কোনো পরিবহন নীতির নথি প্রকাশিত নেই।'),exact=True)).to_be_visible()
   p.goto(base+'/?page=customs-clearance',wait_until='domcontentloaded');expect(button('Open my orders','আমার অর্ডার খুলুন')).to_be_visible();assert 'MARKETPLACE-ONLY-17' not in p.locator('body').inner_text()
   print('PASS',width,w('EN','BN'),': 26 actual shipments, 54 tied non-GPS milestones, retry, selected reference retained across four distinct trade/freight/customs/inquiry views; no border release, duties, media or carrier calls.')
 b.close()
assert before==steady()
