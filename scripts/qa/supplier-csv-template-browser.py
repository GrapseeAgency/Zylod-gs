"""From a downloaded starter file to the exact native importer contract; scoped local supplier only."""
import csv, io, json, os, re, sqlite3, sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();fixture=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-storefront-terms-template-[\w-]+\.sqlite',str(file)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-storefront-browser-'):raise ValueError('Dedicated local CSV fixture required')
f=json.loads(fixture.read_text());seller=f['sellers'][0];db=sqlite3.connect(file);db.execute('pragma foreign_keys=on')
ledger=lambda:{t:db.execute('select * from '+t).fetchall() for t in ['wallets','walletTransactions','orders','payments','buyerPayouts','sellerPayouts']}
untouched=ledger();initial=db.execute('select count(*) from products').fetchone()[0]
cat=None
for i in range(9):
    next_id='qa-woven-cat-'+str(i);name='পরিমিত তাঁত' if i==8 else 'Textile '+str(i)
    db.execute('insert into categories(id,name,slug,parentId,isActive) values(?,?,?,?,1)',(next_id,name,next_id,cat));cat=next_id
db.execute("insert into categories(id,name,slug,isActive) values('qa-retired-root','Retired','qa-retired-root',0)")
db.execute("insert into categories(id,name,slug,isActive,parentId) values('qa-retired-leaf','Inactive ancestor','qa-retired-leaf',1,'qa-retired-root')")
db.commit()
header='name,categoryId,unit,moq,basePrice,stockQuantity'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  w=lambda en,b:b if bn else en
  with b.new_context(viewport={'width':width,'height':840},accept_downloads=True) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':seller['token']}]);uid=c.request.get(base+'/api/profile/me').json()['data']['id']
   assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':uid,'userType':'supplier'},'token':seller['token']}}))+')')
   p=c.new_page();p.set_default_timeout(20000)
   if width==320:c.route(base+'/api/categories',lambda r:r.abort())
   p.goto(base+'/?page=bulk-upload-template',wait_until='domcontentloaded')
   heading=p.get_by_role('heading',name=w('Build a CSV template','সিএসভি টেমপ্লেট তৈরি করুন'));expect(heading).to_be_visible()
   main=p.get_by_role('main').filter(has=heading).last
   def download():
    with p.expect_download() as item:main.get_by_role('button',name=w('Download CSV','সিএসভি ডাউনলোড করুন')).click()
    return Path(item.value.path()).read_bytes().decode('utf-8').splitlines()
   assert download()==[header]
   if width==320:
    retry=main.get_by_role('button',name='বিভাগের তালিকা আবার দেখুন');expect(retry).to_be_visible();c.unroute(base+'/api/categories');retry.click()
   search=main.get_by_role('textbox');search.fill('পরিমিত');select=main.get_by_role('combobox',name=w('Category','বিভাগ'),exact=True)
   select.select_option(cat);expect(main.get_by_text(cat,exact=True)).to_be_visible();assert 'Textile 0 › Textile 1' in select.locator('option:checked').inner_text()
   search.fill('no-match-retain-selection');expect(select).to_have_value(cat)
   main.get_by_role('checkbox').check();main.get_by_role('combobox',name=w('Base unit','মূল একক'),exact=True).select_option('kg')
   downloaded=download();assert downloaded==[header+',bundleSize',','+cat+',kg,,,,']
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   if width==320:
    # Untouched unfinished starter never inserts a demo product.
    r=c.request.post(base+'/api/supplier/bulk-upload',data={'fileName':'untouched-starter.csv','csv':'\n'.join(downloaded)})
    assert r.status==422 and r.json()['data']['createdCount']==0
   main.get_by_role('button',name=w('Go to upload','আপলোডে যান')).click()
   sample=list(csv.reader(downloaded))[1];name='QA তাঁত '+str(width);sample[0]=name;sample[3:]=['২.২৫','৭৪.৫০','১২.২৫','১.১২৫']
   stream=io.StringIO();writer=csv.writer(stream);writer.writerow(downloaded[0].split(','));writer.writerow(sample)
   writer.writerow(['Disabled branch','qa-retired-leaf','kg','1','10','10','1.125'])
   writer.writerow(['Invalid packet',cat,'kg','1','10','10','0.50'])
   writer.writerow(['Excess precision',cat,'kg','1','10.001','10','1.125'])
   writer.writerow(['Identity missing',cat,'bundle','1','10','10','12'])
   p.locator('input[type=file]').set_input_files({'name':'measured-'+str(width)+'.csv','mimeType':'text/csv','buffer':stream.getvalue().encode('utf-8')})
   with p.expect_response(lambda r:r.url==base+'/api/supplier/bulk-upload' and r.request.method=='POST') as up:p.get_by_role('button',name='Upload & process').click()
   ack=up.value.json();assert up.value.status==201 and ack['data']['createdCount']==1 and ack['data']['totalRows']==5 and sorted(x['row'] for x in ack['data']['errors'])==[3,4,5,6],ack
   rec=db.execute('select id,unit,bundleSize,moq,basePrice,currency,stockQuantity,isApproved,categoryId from products where supplierId=? and name=?',(seller['id'],name)).fetchone()
   assert rec and rec[1:]==('kg',1.125,2.25,74.5,'BDT',12.25,0,cat)
   print('PASS',width,'BN' if bn else 'EN','actual download, nine-level category, exact 1.125 kg pack/2.25 MOQ/৳74.50, 4 precise rejections; one pending listing.')
 b.close()
assert db.execute('select count(*) from products').fetchone()[0]==initial+4 and ledger()==untouched
