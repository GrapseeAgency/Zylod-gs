"""Actual, keyboard-operated merchant editor -> public collection, disposable loopback only."""
import json,os,re,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
path=Path(sys.argv[1]).resolve();base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or path.parent.parent!=Path('/tmp') or not path.parent.name.startswith('zylod-storefront-browser-') or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Dedicated loopback storefront fixture required')
f=json.loads(path.read_text());seller=f['sellers'][0];first=f['first'];last=f['last']
def close_network(c):
 c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in [320,360,768,1440]:
  bn=w in [360,1440];c=b.new_context(viewport={'width':w,'height':840});close_network(c)
  c.add_cookies([{'url':base,'name':'auth-token','value':seller['token']}]);uid=c.request.get(base+'/api/profile/me').json()['data']['id']
  c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':seller['token'],'user':{'id':uid,'userType':'supplier'}}}))+')')
  assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
  route=base+'/api/supplier/storefront';legacy=base+'/api/suppliers/storefront';expected_story='Retain this factory story '+str(w)
  assert c.request.patch(base+'/api/supplier/products/'+last,data={'isActive':True}).ok
  assert c.request.put(legacy,data={'customSections':{'featuredProductIds':[],'aboutBio':expected_story}}).ok
  p=c.new_page();p.set_default_timeout(60000);p.goto(base+'/?page=store-featured-products',wait_until='domcontentloaded',timeout=180000)
  search=p.locator('#featured-catalog-search');select='বাছুন' if bn else 'Select'
  nxt=p.get_by_role('button',name='পরের পণ্যগুলো' if bn else 'Next listings',exact=True);nxt.focus();p.keyboard.press('Enter')
  late=p.get_by_role('button',name=re.compile('^'+select+': Last published trim'));expect(late).to_be_enabled()
  search.fill('ROLL-30');expect(late).to_be_enabled();late.focus();p.keyboard.press('Enter')
  search.fill('Cotton pack');pack=p.get_by_role('button',name=re.compile('^'+select+': Cotton pack'));expect(pack).to_be_enabled();pack.focus();p.keyboard.press('Enter')
  selected=p.get_by_role('list').filter(has_text='Last published trim').last
  up=selected.get_by_role('listitem').filter(has_text='Cotton pack').get_by_role('button',name='উপরে তুলুন' if bn else 'Move up')
  up.focus();p.keyboard.press('Enter')
  submit=p.get_by_role('button',name='তালিকা প্রকাশ করুন' if bn else 'Publish collection',exact=True)
  expect(submit).to_be_enabled()
  with p.expect_response(lambda r:r.url==route and r.request.method=='PATCH') as published:
   submit.focus();p.keyboard.press('Enter')
  assert published.value.ok
  snapshot=json.loads(published.value.json()['data']['customSections']);assert snapshot['featuredProductIds']==[first,last] and snapshot['aboutBio']==expected_story
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  go=p.get_by_role('button',name='প্রকাশিত তালিকা দেখুন' if bn else 'View public collection',exact=True);go.focus();p.keyboard.press('Enter')
  panel=p.get_by_role('tabpanel');head=panel.get_by_role('heading',level=3);expect(head.first).to_have_text('Cotton pack');expect(head.nth(1)).to_have_text('Last published trim')
  ccard=panel.locator('a').filter(has_text='Cotton pack');expect(ccard).to_contain_text('৳৭০.২৫' if bn else '৳70.25');expect(ccard).to_contain_text('বান্ডিল (১২ পিস)' if bn else 'bundle (12 pcs)')
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  assert c.request.patch(base+'/api/supplier/products/'+last,data={'isActive':False}).ok
  public=c.request.get(route+'?supplierId='+seller['id']).json()['data'];assert [x['id'] for x in public['featuredProducts']]==[first]
  assert json.loads(public['storeCustomization']['customSections'])['featuredProductIds']==[first]
  assert json.loads(c.request.get(route).json()['data']['storeCustomization']['customSections'])['featuredProductIds']==[first,last]
  p.goto(base+'/?page=store-featured-products',wait_until='domcontentloaded',timeout=180000)
  withdrawn=p.get_by_role('listitem').filter(has_text='আর প্রকাশিত নেই' if bn else 'No longer published');expect(withdrawn).to_be_visible()
  remove=withdrawn.get_by_role('button',name='সরান' if bn else 'Remove',exact=True);remove.focus();p.keyboard.press('Enter');expect(submit).to_be_enabled()
  assert c.request.put(legacy,data={'customSections':{'featuredProductIds':[]},'expectedCustomSections':{'featuredProductIds':[first,last]}}).ok
  with p.expect_response(lambda r:r.url==route and r.request.method=='PATCH') as stale:
   submit.focus();p.keyboard.press('Enter')
  assert stale.value.status==409;expect(p.get_by_role('alert').filter(has_text=re.compile('changed since|বদলেছে'))).to_be_visible()
  assert json.loads(c.request.get(route).json()['data']['storeCustomization']['customSections'])['featuredProductIds']==[]
  assert p.get_by_role('listitem').filter(has_text='Cotton pack').count()==1
  print('PASS merchant pins page-2 SKU, reorders and publishes exact pack; public withdrawal and stale preserved draft',w,'BN' if bn else 'EN',flush=True)
  c.close()
 b.close()
