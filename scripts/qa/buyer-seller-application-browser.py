"""Local synthetic applicants and colored square only. No real company, phone, ID or bank."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-seller-application-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
actors=json.loads((db.parent/'actors.json').read_text());png=(db.parent/'fixture.png').read_bytes();ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);tbls=['supplierProfiles','orders','payments','wallets','paymentMethods'];snapshot=lambda:tuple(ro.execute('select count(*) from '+t).fetchone()[0] for t in tbls);unchanged=snapshot();expect.set_options(timeout=35000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en';user='web-buyer-'+str(w)
  def ctx(id,role):
   c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_cookies([{'name':'auth-token','value':actors[id],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':id,'userType':role},'token':actors[id]}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')');return c
  c=ctx(user,'buyer')
  if w in (320,1440):c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const v=await f(...args);if(new URL(v.url).pathname==='/api/buyer/seller-application/file'&&v.status===201)throw Error('synthetic lost acknowledgment');return v}})()""")
  p=c.new_page();p.set_default_timeout(35000);p.goto(base+'/?page=seller-registration',wait_until='domcontentloaded');v=p.locator('[data-seller-application]');posts=[];p.on('request',lambda r:posts.append(urlsplit(r.url).path) if r.method=='POST' else None)
  title='নমুনা ব্যবসা '+str(w)
  for k,val in [('companyName',title),('ownerName','Synthetic applicant'),('district','টাঙ্গাইল'),('area','দেলদুয়ার')]:v.locator('[data-app-field='+k+']').fill(val)
  v.locator('[data-application-next]').click();v.locator('[data-application-image]').set_input_files({'name':'PRIVATE-generated.png','mimeType':'image/png','buffer':png});v.locator('[data-application-preview]').click();expect(v.locator('[data-application-review]')).to_contain_text(title);expect(v.locator('[data-application-file]')).to_be_disabled();v.locator('[data-application-cancel]').click();assert not ro.execute('select 1 from buyerSellerApplications where ownerId=?',(user,)).fetchone();v.locator('[data-application-preview]').click()
  for tag in ('policy','consent','role'):v.locator('[data-application-'+tag+']').check()
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');v.locator('[data-application-file]').click()
  if w in (320,1440):expect(v.get_by_role('alert')).to_be_visible();p.reload(wait_until='domcontentloaded');v.locator('[data-application-original]').click()
  expect(v.locator('[data-application-receipt]')).to_be_visible();expect(v.locator('[data-application-state]')).to_have_attribute('data-application-state','awaiting_marketplace_review');assert posts.count('/api/buyer/seller-application/file')==1 and '/api/suppliers' not in posts
  app=ro.execute('select id from buyerSellerApplications where ownerId=?',(user,)).fetchone()[0];doc=ro.execute('select id from buyerSellerApplicationDocuments where applicationId=?',(app,)).fetchone()[0];assert ro.execute('select userType from users where id=?',(user,)).fetchone()[0]=='buyer'
  href=v.locator('[data-application-document] a').get_attribute('href');assert c.request.get(base+href).body()==png;c.close()
  o=ctx('staff','admin')
  if w in (360,768):o.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const v=await f(...args);if(new URL(v.url).pathname==='/api/admin/seller-applications/review'&&v.status===201)throw Error('synthetic lost staff decision');return v}})()""")
  q=o.new_page();q.set_default_timeout(35000);q.goto(base+'/?page=admin-suppliers',wait_until='domcontentloaded');panel=q.locator('[data-seller-app-queue]');panel.locator('[data-open-app-queue]').click();panel.locator('[data-application-queue-row="'+app+'"]').click();r=panel.locator('[data-application-staff-detail]');expect(r).to_contain_text(title);expect(r.locator('[data-op=approve_application]')).to_be_disabled();assert o.request.get(base+r.locator('[data-op-private-file]').get_attribute('href')).body()==png
  choose=r.locator('[data-op=accept_document][data-op-id="'+doc+'"]');choose.click();expect(panel.locator('[data-operator-file]')).to_be_disabled();panel.locator('[data-operator-cancel]').click();assert ro.execute('select decision from buyerSellerApplicationDocuments where id=?',(doc,)).fetchone()[0]=='pending';choose.click();panel.locator('[data-operator-attest]').check();panel.locator('[data-operator-file]').click()
  if w in (360,768):expect(panel.get_by_role('alert')).to_be_visible();q.reload(wait_until='domcontentloaded');panel.locator('[data-open-app-queue]').click();panel.locator('[data-operator-recover]').click()
  expect(panel.locator('[data-operator-result]')).to_have_attribute('data-operator-result','accept_document');expect(panel.locator('[data-op=approve_application]')).to_be_disabled();assert ro.execute('select decision from buyerSellerApplicationDocuments where id=?',(doc,)).fetchone()[0]=='accepted';assert ro.execute('select userType from users where id=?',(user,)).fetchone()[0]=='buyer';assert snapshot()==unchanged
  assert q.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),q.evaluate("[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2&&e.getBoundingClientRect().width).slice(0,12).map(e=>[e.tagName,e.className,e.getBoundingClientRect().right])");o.close();print('PASS',w,lang,'buyer terms/private review and cancelled/no-file preview; one actual application despite lost response; staff exact original, no approval for incomplete evidence, private document decision recovery; no supplier role, public listing or payout.',flush=True)
 b.close()
