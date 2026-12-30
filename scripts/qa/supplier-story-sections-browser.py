"""Actual supplier story/banner editors, visitor view and independent restore reads. Local fixture only."""
import json,os,re,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
path=Path(sys.argv[1]).resolve();base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or path.parent.parent!=Path('/tmp') or not path.parent.name.startswith('zylod-storefront-browser-') or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Dedicated loopback storefront fixture required')
f=json.loads(path.read_text());seller=f['sellers'][0];other=f['sellers'][1]
def closed(c):
 c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in [320,360,768,1440]:
  bn=w in (360,1440);c=b.new_context(viewport={'width':w,'height':840});closed(c)
  c.add_cookies([{'url':base,'name':'auth-token','value':seller['token']}]);uid=c.request.get(base+'/api/profile/me').json()['data']['id']
  c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':seller['token'],'user':{'id':uid,'userType':'supplier'}}}))+')')
  assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
  route=base+'/api/supplier/storefront';legacy=base+'/api/suppliers/storefront';old='Earlier mill introduction '+str(w)
  banner={'id':'woven','title':'Cloth samples','subtitle':'','imageUrl':'','linkUrl':'','isActive':True}
  extra={'ownerNote':'Retain the unknown legacy structure','array':[3,'যাচাই']}
  assert c.request.put(legacy,data={'customSections':json.dumps({'banners':[banner],'aboutBio':old,'mainExportMarkets':['Dhaka'],'legacyShowcase':extra}),'theme':'default'}).ok
  def sections():return json.loads(c.request.get(route).json()['data']['storeCustomization']['customSections'])
  p=c.new_page();p.set_default_timeout(60000);p.goto(base+'/?page=store-story-about',wait_until='domcontentloaded',timeout=180000)
  field=p.get_by_placeholder(re.compile('Describe your manufacturing heritage'));expect(field).to_have_value(old)
  first=('এই কারখানায় পাটের কাপড় বোনা হয়। ' if bn else 'This mill weaves jute cloth. ')+str(w);field.fill(first)
  q=c.new_page();q.set_default_timeout(60000);q.goto(base+'/?page=store-banner-editor',wait_until='domcontentloaded',timeout=180000)
  title=q.get_by_placeholder('e.g. Factory Direct Wholesale');expect(title).to_have_value(banner['title']);new_banner='Jute rolls '+str(w);title.fill(new_banner)
  publish=q.get_by_role('button',name='Publish',exact=True)
  with q.expect_response(lambda r:r.url==route and r.request.method=='PATCH') as banner_save:
   publish.focus();q.keyboard.press('Enter')
  assert banner_save.value.ok and sections()['aboutBio']==old
  save=p.get_by_role('button',name=re.compile('Save Profile|Saved!'))
  with p.expect_response(lambda r:r.url==route and r.request.method=='PATCH') as story_save:
   save.focus();p.keyboard.press('Enter')
  assert story_save.value.ok
  now=sections();assert now['aboutBio']==first and now['banners'][0]['title']==new_banner and now['legacyShowcase']==extra and now['mainExportMarkets']==['Dhaka']
  # Another normally signed-in editor changes THIS field after the old draft was opened.
  mine='এই খসড়া জমা হয়নি '+str(w);field.fill(mine);saved='Seller record after the second editor '+str(w)
  assert c.request.put(legacy,data={'customSections':{'aboutBio':saved},'expectedCustomSections':{'aboutBio':first}}).ok
  with p.expect_response(lambda r:r.url==route and r.request.method=='PATCH') as refused:
   save.focus();p.keyboard.press('Enter')
  assert refused.value.status==409
  expect(field).to_have_value(mine);expect(p.get_by_role('alert').filter(has_text='changed since')).to_be_visible()
  assert sections()['aboutBio']==saved and sections()['banners'][0]['title']==new_banner
  p.get_by_role('button',name='Load saved profile and discard this draft').click();expect(field).to_have_value(saved)
  guest=b.new_context(viewport={'width':w,'height':840});closed(guest)
  guest.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+')');g=guest.new_page();g.set_default_timeout(60000)
  for shop in [seller,other]:
   g.goto(base+'/?page=seller-storefront&supplierId='+shop['id'],wait_until='domcontentloaded',timeout=180000)
   tab=g.get_by_role('tab',name='কোম্পানির পরিচিতি' if bn else 'Company profile',exact=True);tab.focus();g.keyboard.press('Enter')
   expect(g.get_by_role('heading',name=re.compile(shop['name'])).last).to_be_visible();panel=g.get_by_role('tabpanel')
   if shop==seller:
    expect(panel.get_by_text(saved,exact=True)).to_be_visible()
    expect(panel.get_by_text('Dhaka',exact=True)).to_be_visible()
   else:
    expect(panel).to_contain_text('কোম্পানির পরিচিতি প্রকাশ করেননি' if bn else 'has not published company profile details')
    assert panel.get_by_text(saved,exact=True).count()==0
   assert 'store-story-about' not in g.url and panel.get_by_role('textbox').count()==0
   assert g.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  print('PASS independent banner + factory story; stale draft refused and preserved; public store-specific read-only profile',w,'BN' if bn else 'EN',flush=True)
  guest.close();c.close()
 b.close()
