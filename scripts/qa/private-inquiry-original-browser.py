"""Exercise cold browser recovery from one real, committed private inquiry; synthetic actors only."""
import json,os,re,sqlite3,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-private-inquiry-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
tok=json.loads((db.parent/'actors.json').read_text())['owner'];ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
n=lambda sql:ro.execute(sql).fetchone()[0]
snap=lambda:tuple(n('select count(*) from '+t) for t in ('sellerCustomerQueries','notifications','orders','payments','wallets'))
expect.set_options(timeout=45000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'],args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in [320,360,768,1440]:
  bn=w in (320,768);lang='bn' if bn else 'en'
  c=b.new_context(viewport={'width':w,'height':820})
  c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'url':base,'name':'auth-token','value':tok}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':tok,'user':{'id':'owner','userType':'buyer'}}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  assert c.request.patch(base+'/api/profile/language',data={'language':lang}).ok
  p=c.new_page();p.set_default_timeout(45000);p.goto(base+'/?page=seller-storefront&supplierId=store-exact',wait_until='domcontentloaded')
  ask=p.get_by_role('button',name=('সরবরাহকারীকে ব্যক্তিগত প্রশ্ন করুন' if bn else 'Ask the seller privately'),exact=True)
  dialog=p.get_by_role('dialog');ask.focus();p.keyboard.press('Enter');expect(dialog).to_be_visible()
  subject='Private QA '+uuid.uuid4().hex[:12];msg='Privately requested pack '+uuid.uuid4().hex[:12];dialog.locator('#private-ask-subject').fill(subject);dialog.locator('#private-ask-message').fill(msg)
  old=snap();record={};writes=[];reads=[]
  def lose(route):
   assert route.request.method=='POST';writes.append(route.request.post_data_json);real=route.fetch();assert real.status==201,real.text();record.update(real.json()['data']);route.fulfill(status=503,content_type='application/json',body='{"error":"Local acknowledgement deliberately lost."}')
  p.route('**/api/queries',lose,times=1)
  dialog.get_by_role('button',name=('ব্যক্তিগত অনুসন্ধান পাঠান' if bn else 'Send private inquiry'),exact=True).click();expect(dialog.locator('[data-read-inquiry-original]')).to_be_visible()
  saved=p.evaluate("JSON.stringify(Object.entries(sessionStorage))");assert subject not in saved and msg not in saved
  p.on('request',lambda r:reads.append({'method':r.method,'url':r.url,'body':r.post_data}) if urlsplit(r.url).path in ('/api/queries','/api/queries/receipt') else None)
  p.reload(wait_until='domcontentloaded');ask.focus();p.keyboard.press('Enter');expect(dialog.locator('#private-ask-message')).to_have_count(0)
  btn=dialog.locator('[data-read-inquiry-original]');btn.focus();p.keyboard.press('Enter');expect(dialog.locator('[data-private-inquiry-original]')).to_contain_text('store-exact');expect(dialog.get_by_text(record['id'],exact=True)).to_be_visible()
  assert len(writes)==1 and reads==[{'method':'GET','url':base+'/api/queries/receipt?supplierId=store-exact','body':None}],reads
  after=snap();assert after==(old[0]+1,old[1]+1,*old[2:]),(old,after)
  assert ro.execute('select buyerId,supplierId,subject,message from sellerCustomerQueries where id=?',(record['id'],)).fetchone()==('owner','store-exact',subject,msg)
  assert ro.execute('select userId from notifications where relatedEntityId=?',(record['id'],)).fetchall()==[('shop-a',)]
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');c.close();print('PASS',w,lang,'lost acknowledgement, cold exact-shop original without question re-entry; one write/one seller notice, no financial writes.',flush=True)
 b.close()
