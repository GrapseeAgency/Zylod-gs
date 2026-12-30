"""Warehouse listing-management reads and keyboard routes; never edits a product."""
import json,os,re,sys
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
path=Path(sys.argv[1]).resolve();base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or path.parent.parent!=Path('/tmp') or not path.parent.name.startswith('zylod-owner-window-browser-') or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Dedicated disposable owner window required')
f=json.loads(path.read_text())
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in [320,360,768,1440]:
  bn=w in (360,1440);ctx=b.new_context(viewport={'width':w,'height':840})
  ctx.add_cookies([{'url':base,'name':'auth-token','value':f['token']}]);ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':f['token'],'user':{'id':f['uid'],'userType':'supplier'}}}))+')')
  ctx.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'},timeout=120000).ok
  p=ctx.new_page();p.set_default_timeout(60000)
  p.goto(base+'/?page=product-listings-manager',wait_until='domcontentloaded',timeout=180000)
  status=p.get_by_role('status').filter(has_text=re.compile('Matching listings|মিল পাওয়া পণ্য'))
  expect(status).to_contain_text('১০৫' if bn else '105',timeout=60000)
  expect(p.get_by_text('নতুন যৌথ ক্রয় বন্ধ আছে; আগের প্রতিশ্রুতি অপরিবর্তিত।' if bn else 'New group pools are paused; existing commitments are unchanged.',exact=True)).to_be_visible()
  assert p.get_by_role('button',name='Pool',exact=True).count()==0
  next=p.get_by_role('button',name='পরের পণ্যগুলো' if bn else 'Next listings',exact=True)
  if w==360:
   def cut(r):
    if parse_qs(urlparse(r.request.url).query).get('after'):r.abort()
    else:r.continue_()
   p.route('**/api/supplier/products/catalog-window?**',cut)
   next.focus();p.keyboard.press('Enter');expect(p.get_by_role('alert').filter(has_text='Network error')).to_be_visible()
   p.unroute('**/api/supplier/products/catalog-window?**',cut);retry=p.get_by_role('button',name=re.compile('Retry|আবার চেষ্টা|পুনরায়'));retry.focus();p.keyboard.press('Enter')
  else:next.focus();p.keyboard.press('Enter')
  expect(status).to_contain_text('পৃষ্ঠা ২' if bn else 'Catalog page 2')
  search=p.get_by_role('textbox',name=re.compile('Search inventory by name or SKU|নাম বা SKU'))
  search.fill('Foreign base cloth');foreign=p.get_by_role('heading',name='Foreign base cloth');expect(foreign).to_be_visible()
  card=foreign.locator('../../..');expect(card).to_contain_text('USD ২৫.৫০' if bn else 'USD 25.50');assert '৳' not in card.inner_text()
  search.fill('নীল-চেক-০১');old=p.get_by_role('heading',name='Old jacquard',exact=True);expect(old).to_be_visible()
  card=old.locator('../../../..');expect(card).to_contain_text('পুরনো-তাঁত-01');expect(card).to_contain_text('নীল-চেক-০১')
  expect(card).to_contain_text('বান্ডিল (১২ পিস)' if bn else 'bundle (12 pcs)')
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  approved=p.get_by_role('button',name='অনুমোদিত' if bn else 'Approved',exact=True);approved.focus();p.keyboard.press('Enter')
  expect(status).to_contain_text('মিল পাওয়া পণ্য: ০' if bn else 'Matching listings: 0')
  pending=p.get_by_role('button',name='যাচাইয়ের অপেক্ষায়' if bn else 'Pending review',exact=True);pending.focus();p.keyboard.press('Enter')
  expect(old).to_be_visible()
  edit=old.locator('../../../..').get_by_role('button',name='Edit',exact=True)
  with p.expect_response(lambda r:urlparse(r.url).path=='/api/supplier/products/'+f['pid'] and r.request.method=='GET') as detail:
   edit.focus();p.keyboard.press('Enter')
  assert detail.value.ok and detail.value.json()['data']['id']==f['pid']
  assert 'seller-edit-product' in p.url and f['pid'] in p.url
  print('PASS large owner inventory: stable next page, exact option and listing SKUs, moderation, recorded currency/pack, keyboard editor',w,'BN' if bn else 'EN',flush=True)
  ctx.close()
 b.close()
