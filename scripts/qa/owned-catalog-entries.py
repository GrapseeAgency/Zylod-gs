"""Exercise the actual supplier center and bulk-import receipt links without production traffic."""
import json,os,re,sys,uuid
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
fpath=Path(sys.argv[1]).resolve(); base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or fpath.parent.parent!=Path('/tmp') or not fpath.parent.name.startswith('zylod-storefront-browser-') or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Dedicated disposable fixture required')
f=json.loads(fpath.read_text());s=f['sellers'][0];old=os.environ.get('ZYLOD_BASELINE')=='1'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in ([360] if old else [320,360,768,1440]):
  bn=w in (360,1440)
  c=b.new_context(viewport={'width':w,'height':840})
  c.add_cookies([{'url':base,'name':'auth-token','value':s['token']}]);user=c.request.get(base+'/api/profile/me').json()['data']
  assert user['userType']=='supplier' and user['supplierProfile']['id']==s['id']
  c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':s['token'],'user':{'id':user['id'],'userType':'supplier','companyName':s['name']}}}))+')')
  c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
  p=c.new_page();p.set_default_timeout(90000)
  p.goto(base+'/?page=supplier-center',wait_until='domcontentloaded',timeout=180000)
  if old:
   p.get_by_role('heading',name='Update Catalog').click()
   expect(p.get_by_text('No supplier selected',exact=True)).to_be_visible()
   print('REPRO supplier center Update Catalog reached an empty public supplier catalog',flush=True)
   c.close();continue
  btn=p.get_by_role('link',name=re.compile('Update Catalog|ক্যাটালগ হালনাগাদ'));btn.focus();p.keyboard.press('Enter')
  expect(p.get_by_role('heading',name='Cotton pack',exact=True)).to_be_visible()
  search=p.get_by_role('textbox',name=re.compile('Search inventory by name or SKU|নাম বা SKU দিয়ে পণ্য খুঁজুন'))
  search.fill('Local cloth 31');expect(p.get_by_role('heading',name='Local cloth 31',exact=True)).to_be_visible()
  assert 'product-listings-manager' in p.url
  cat=c.request.get(base+'/api/products/'+f['first']).json()['data']['categoryId']
  draft='Supplier QA trim '+uuid.uuid4().hex[:8];csv='name,categoryId,unit,moq,basePrice,stockQuantity\n'+draft+','+cat+',kg,2.25,23.75,50'
  p.goto(base+'/?page=bulk-upload-products',wait_until='domcontentloaded',timeout=180000)
  p.locator('input[type=file]').set_input_files({'name':'local-rehearsal.csv','mimeType':'text/csv','buffer':csv.encode()})
  send=p.get_by_role('button',name='Upload & process');send.focus()
  with p.expect_response(lambda r:urlparse(r.url).path=='/api/supplier/bulk-upload' and r.request.method=='POST') as up:p.keyboard.press('Enter')
  assert up.value.status==201,up.value.status
  expect(p.get_by_text('1 of 1 rows created',exact=True)).to_be_visible()
  goto=p.get_by_role('button',name=re.compile('Go to my products|আমার পণ্য'));goto.focus();p.keyboard.press('Enter')
  row=p.get_by_role('heading',name=draft,exact=True);expect(row).to_be_visible()
  expect(row.locator('..')).to_contain_text('যাচাইয়ের অপেক্ষায়' if bn else 'Pending review')
  result=c.request.get(base+'/api/products?supplierId='+s['id']+'&search='+draft).json()
  assert result['pagination']['total']==0
  print('PASS supplier center and confirmed CSV receipt → actual owner inventory and pending listing, not in public catalog',w,'BN' if bn else 'EN',flush=True)
  c.close()
 b.close()
