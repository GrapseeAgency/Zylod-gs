"""Published shipping information and no commercial actions. Isolated fixture and loopback only."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();fixture=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-trade-terms-shipping[\w-]+\.sqlite',str(file)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-trade-terms-'):raise ValueError('Fresh isolated shipping-policy fixture required')
f=json.loads(fixture.read_text());u=f['buyer'];db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
steady=lambda:{t:db.execute('select count(*) from '+t).fetchone()[0] for t in ['orders','orderTracking','payments','buyerGoodsReceipts','registrationPolicyReceipts']};before=steady()
with sync_playwright() as pw:
 api=pw.request.new_context(base_url=base,extra_http_headers={'Authorization':'Bearer '+f['adminToken']})
 def publish(stamp,active=True,translated=True):
  doc={'titleEn':'Shipping fixture','titleBn':'পরিবহন নমুনা','contentEn':'Dispatch fixture '+stamp,'contentBn':'পরিবহন পরীক্ষার নথি '+stamp if translated else None,'version':'7.2','effectiveDate':'2026-01-02T21:00:00.000Z','isActive':active};r=api.put('/api/admin/legal/shipping_policy',data=doc);assert r.ok,r.text()
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  w=lambda a,b:b if bn else a;stamp='S'+str(width);publish(stamp)
  with b.new_context(viewport={'width':width,'height':860}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':u['token'],'user':{'id':u['id'],'userType':'buyer'}}}))+')')
   p=c.new_page();p.set_default_timeout(16000)
   reg=p.get_by_role('region',name=w('Published document','প্রকাশিত নথি'));question=w('Fixture question ','পরীক্ষার প্রশ্ন ')+'shipping_policy'
   for entry in ['shipping-policies','shipping-policy','delivery-policy','logistics-delivery-policy','shipping-policy-detail']:
    p.goto(base+'/?page='+entry,wait_until='domcontentloaded');expect(reg).to_contain_text(w('Dispatch fixture ','পরিবহন পরীক্ষার নথি ')+stamp);expect(reg).to_contain_text('7.2');expect(reg.locator('time')).to_contain_text(w('3 Jan','৩'))
    p.get_by_text(question,exact=True).click();expect(p.get_by_text(w('Published answer ','প্রকাশিত উত্তর ')+'shipping_policy',exact=True)).to_be_visible()
    body=p.locator('body').inner_text();assert not any(s in body for s in ['FOB','CIF','72 hours','Hidden question','Fixture question buyer_terms']);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   links=p.get_by_role('navigation',name=w('Related pages','সংশ্লিষ্ট পৃষ্ঠা'))
   links.get_by_role('button',name=w('Shipping questions','পরিবহন বিষয়ে প্রশ্ন'),exact=True).click();expect(p.get_by_role('heading',name=w('Shipping questions','পরিবহন বিষয়ে প্রশ্ন'),exact=True).first).to_be_visible();expect(reg).to_have_count(0);expect(p.get_by_text(question,exact=True)).to_be_visible()
   links.get_by_role('button',name=w('Read the shipping policy','পরিবহন নীতি পড়ুন'),exact=True).click();expect(reg).to_contain_text(stamp)
   publish(stamp,False);p.reload(wait_until='domcontentloaded');expect(reg).to_contain_text(w('No shipping policy document is published here.','এখানে কোনো পরিবহন নীতির নথি প্রকাশিত নেই।'));expect(p.get_by_text(question,exact=True)).to_be_visible()
   stamp+='R';publish(stamp,translated=False);p.route(base+'/api/legal/shipping_policy',lambda r:r.abort(),times=1);p.reload(wait_until='domcontentloaded');expect(reg.get_by_role('alert')).to_be_visible();reg.get_by_role('button',name=w('Try again','আবার চেষ্টা করুন')).click()
   expect(reg).to_contain_text('Dispatch fixture '+stamp)
   if bn:expect(reg).to_contain_text('প্রকাশিত বিবরণটি ইংরেজিতে দেওয়া আছে।')
   print('PASS',width,w('EN','BN'),': five actual policy destinations and dedicated FAQ, independent withdrawal and FAQ visibility, honest English fallback, Dhaka effective date and retry.')
 b.close()
 assert steady()==before
