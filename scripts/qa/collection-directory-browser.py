"""Opt-in publication is tested locally; no real addresses or location permissions."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-collection-ui-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-collection-ui-'):raise ValueError('Dedicated local directory only')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
unchanged=lambda:{t:db.execute('select * from '+t+' order by rowid').fetchall() for t in ('orders','subOrders','payments','walletTransactions','warehouseLocations','warehouseSkuLocationStocks','shipmentPickupOffers','shipmentPickupChoice','buyerPickupSelections')};before=unchanged()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  w=lambda a,b:b if bn else a;district='Zone-'+str(width);name='Public counter '+str(width);address='Only shared on explicit approval '+str(width);api=base+'/api/supplier/pickup-points';keep={};counts={'post':0,'orig':0}
  def setup(role):
   u=actors[str(width)][role];ctx=b.new_context(viewport={'width':width,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')');p=ctx.new_page();p.set_default_timeout(17000);return ctx,p
  supplier,s=setup('supplier');buyer,p=setup('buyer');btn=lambda page,en,bn:page.get_by_role('button',name=w(en,bn),exact=True)
  def lost(r):
   if r.request.method=='POST':
    counts['post']+=1;k=r.request.headers['idempotency-key']
    if not keep:
     keep.update(key=k,body=r.request.post_data_json)
     if committed:
      v=r.fetch();assert v.status==201,v.text();keep['id']=v.json()['data']['id']
     return r.abort()
    assert k==keep['key'] and r.request.post_data_json==keep['body']
   if r.request.method=='GET' and r.request.headers.get('idempotency-key'):
    counts['orig']+=1;assert r.request.headers['idempotency-key']==keep['key'] and not r.request.post_data
   r.continue_()
  try:
   supplier.route(api+'*',lost);s.goto(base+'/?page=inventory-warehouse-locations',wait_until='domcontentloaded');s.get_by_role('button',name='Manage public collection points',exact=True).click();btn(s,'Publish a collection point','একটি সংগ্রহ কেন্দ্র প্রকাশ করুন').click()
   p.goto(base+'/?page=logistics',wait_until='domcontentloaded');p.get_by_role('button',name=re.compile('Supplier collection points')).first.click()
   def search(page,d):
    page.get_by_label(w('Exact district','নির্দিষ্ট জেলা'),exact=True).fill(d);btn(page,'Search directory','তালিকায় খুঁজুন').click()
   search(p,'Archive-'+str(width));expect(p.get_by_role('heading',name='Archive '+str(width)+'-13',exact=True)).to_be_visible()
   bad=lambda r:r.abort() if 'cursor=' in r.request.url else r.continue_()
   p.route(base+'/api/pickup-points?**cursor=*',bad,times=1);btn(p,'More locations','আরও স্থান').click();expect(p.get_by_role('alert').filter(has_text=w('More locations could not be loaded','আরও স্থান লোড হয়নি'))).to_be_visible();btn(p,'More locations','আরও স্থান').click();expect(p.get_by_role('heading',name='Archive '+str(width)+'-00',exact=True)).to_be_visible()
   search(p,district);expect(p.get_by_text(w('No collection points match this directory search.','এই অনুসন্ধানে কোনো সংগ্রহ কেন্দ্র পাওয়া যায়নি।'),exact=True)).to_be_visible();assert 'Ship-from-only-' not in p.locator('body').inner_text()
   def fields(addr):
    for en,bangla,val in [('Public point name','কেন্দ্রের প্রকাশ্য নাম',name),('Public district','প্রকাশ্য জেলা',district),('Public city','প্রকাশ্য শহর','ঢাকা'),('Public collection address','সংগ্রহের প্রকাশ্য ঠিকানা',addr),('Declared daily visits (optional)','ঘোষিত দৈনিক দর্শনার্থী (ঐচ্ছিক)','০' if bn else '0')]:s.get_by_label(w(en,bangla),exact=True).fill(val)
    btn(s,'Add opening period','সময় যোগ করুন').click();s.get_by_role('combobox',name=w('Weekday','বার'),exact=True).select_option('2');s.get_by_label(w('Opening time','শুরুর সময়'),exact=True).fill('08:30');s.get_by_label(w('Closing time','শেষের সময়'),exact=True).fill('12:00')
   review=btn(s,'Review public details','প্রকাশ্য তথ্য পর্যালোচনা');confirm=btn(s,'Confirm publication','প্রকাশ নিশ্চিত করুন');authorize=s.get_by_role('checkbox',name=w('I authorize publishing these exact details publicly.','আমি ঠিক এই তথ্য প্রকাশের অনুমতি দিচ্ছি।'),exact=True)
   fields(address);review.click();expect(confirm).to_be_disabled();btn(s,'Back to editing','সম্পাদনায় ফিরুন').click();assert counts['post']==0;review.click();authorize.check();confirm.click();check=btn(s,'Check original publication','মূল প্রকাশনা যাচাই করুন');expect(check).to_be_visible();assert address not in s.evaluate('JSON.stringify(localStorage)')
   s.reload(wait_until='domcontentloaded');check.click()
   if not committed:
    fields(address+' changed');review.click();authorize.check();confirm.click();expect(s.get_by_role('alert').filter(has_text=w('These details differ','এই তথ্য আগের পর্যালোচনার সঙ্গে মেলে না'))).to_be_visible();assert counts['post']==1;btn(s,'Back to editing','সম্পাদনায় ফিরুন').click();s.get_by_label(w('Public collection address','সংগ্রহের প্রকাশ্য ঠিকানা'),exact=True).fill(address);review.click();authorize.check();confirm.click()
   expect(s.get_by_role('heading',name=w('Original point publication','কেন্দ্র প্রকাশের মূল নথি'),exact=True)).to_be_visible();assert counts=={'post':1 if committed else 2,'orig':1};btn(s,'Return to point list','কেন্দ্রের তালিকায় ফিরুন').click()
   search(p,district);card=p.get_by_role('listitem').filter(has=p.get_by_role('heading',name=name,exact=True));expect(card).to_contain_text(address);expect(card).to_contain_text(w('Coordinates not provided','স্থানাঙ্ক জানানো হয়নি'));expect(card).to_contain_text('08:30');expect(card).to_contain_text(w('not live availability','তাৎক্ষণিক প্রাপ্যতা নয়'))
   search(s,district);mine=s.get_by_role('listitem').filter(has=s.get_by_role('heading',name=name,exact=True));mine.get_by_role('button',name=w('Review or edit this point','কেন্দ্র পর্যালোচনা বা সম্পাদনা')).click();s.get_by_label(w('Public collection address','সংগ্রহের প্রকাশ্য ঠিকানা'),exact=True).fill(address+' revised');review.click();authorize.check();confirm.click();expect(s.get_by_role('status').filter(has_text=w('Point revision saved','কেন্দ্রের সংশোধন সংরক্ষিত'))).to_be_visible();btn(s,'Return to point list','কেন্দ্রের তালিকায় ফিরুন').click()
   search(p,district);expect(card).to_contain_text(address+' revised');search(s,district);mine.get_by_role('button',name=w('Review or edit this point','কেন্দ্র পর্যালোচনা বা সম্পাদনা')).click();btn(s,'Review unpublishing','প্রকাশ প্রত্যাহার পর্যালোচনা').click()
   withdraw=btn(s,'Confirm withdrawal','প্রত্যাহার নিশ্চিত করুন');expect(withdraw).to_be_disabled();s.get_by_role('checkbox').check();withdraw.click();expect(s.get_by_role('status').filter(has_text=w('Point revision saved','কেন্দ্রের সংশোধন সংরক্ষিত'))).to_be_visible();btn(s,'Return to point list','কেন্দ্রের তালিকায় ফিরুন').click()
   search(p,district);expect(p.get_by_text(w('No collection points match this directory search.','এই অনুসন্ধানে কোনো সংগ্রহ কেন্দ্র পাওয়া যায়নি।'),exact=True)).to_be_visible();assert db.execute('select published, revision from supplierPickupPoints where name=?',(name,)).fetchone()==(0,3)
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and s.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   print('PASS',width,w('EN','BN'),': real owner publish/review/edit/withdraw, exact interrupted recovery without stored address, unknown map vs zero capacity, public paging/retry, warehouses untouched.')
  finally:supplier.close();buyer.close()
 b.close()
assert before==unchanged()
