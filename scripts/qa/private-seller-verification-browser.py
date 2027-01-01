"""Fresh local database, colored PNG only. No external issuer, user or provider is contacted."""
import io,json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-seller-evidence-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
actors=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);expect.set_options(timeout=30000);s=io.BytesIO();Image.new('RGB',(12,12),'#f1ac54').save(s,'PNG');png=s.getvalue()
def count():return sql.execute("select count(*) from sellerVerificationDocuments where supplierId='profile-merchant'").fetchone()[0]
def wallet():return tuple(sql.execute('select count(*) from '+t).fetchone()[0] for t in ['wallets','orders','payments'])
stable=wallet()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  lang='bn' if w in (320,768) else 'en';n=count();auth=actors['merchant'];c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_cookies([{'url':base,'name':'auth-token','value':auth}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':auth}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  if w in (320,1440):c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const v=await f(...args);if(new URL(v.url).pathname.endsWith('/verification-register/file')&&v.status===201)throw Error('fixture dropped acknowledgment');return v}})()""")
  p=c.new_page();p.set_default_timeout(30000);writes=[];p.on('request',lambda r:writes.append(r.headers.get('idempotency-key')) if r.method=='POST' and urlsplit(r.url).path=='/api/supplier/verification-register/file' else None)
  p.goto(base+'/?page='+('seller-verification' if w in (320,1440) else 'seller-verification-status'),wait_until='domcontentloaded');v=p.locator('[data-seller-evidence]');expect(v.get_by_role('heading',level=1)).to_have_text('মার্কেটপ্লেস যাচাই' if lang=='bn' else 'Marketplace verification')
  deep=v.locator('[data-evidence-row=archive-00]');expect(v.locator('[data-evidence-row]').first).to_be_visible()
  for _ in range(5):
   if deep.count():break
   old=v.locator('[data-evidence-row]').count();v.locator('[data-evidence-more]').click();p.wait_for_function('(n)=>document.querySelectorAll("[data-evidence-row]").length>n',arg=old)
  deep.click();expect(v.locator('[data-evidence-detail]')).to_contain_text('মূল ব্যক্তিগত ফাইল পাওয়া যাচ্ছে না।' if lang=='bn' else 'Original private file unavailable.')
  v.locator('[data-evidence-type]').select_option('bank_statement');v.locator('[data-evidence-image]').set_input_files({'name':'generated-not-real.png','mimeType':'image/png','buffer':png});v.locator('[data-evidence-preview]').click();expect(v.locator('[data-evidence-file]')).to_be_disabled();v.locator('[data-evidence-cancel]').click();expect(v.locator('[data-evidence-review]')).to_have_count(0);assert writes==[] and count()==n
  v.locator('[data-evidence-preview]').click();v.locator('[data-evidence-consent]').check();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');v.locator('[data-evidence-file]').click()
  if w in (320,1440):
   expect(v.get_by_role('alert')).to_be_visible();p.reload(wait_until='domcontentloaded');v.locator('[data-evidence-recover]').click()
  expect(v.locator('[data-evidence-original]')).to_be_visible();v.locator('[data-evidence-original] button').click();link=v.locator('[data-evidence-private]');expect(link).to_be_visible();href=link.get_attribute('href');assert re.fullmatch('/api/supplier/verification/[^/]+/file',href);assert c.request.get(base+href).body()==png
  p.reload(wait_until='domcontentloaded');v.locator('[data-evidence-last]').click();expect(v.locator('[data-evidence-original]')).to_be_visible();assert len(writes)==1 and count()==n+1 and wallet()==stable
  assert 'generated-not-real' not in p.evaluate('JSON.stringify(sessionStorage)');c.close();print('PASS',w,lang,'exact archive, real private review/no-write cancellation, one filing, original recovery after reload, owner-only private bytes; roles, payments and wallet unchanged.',flush=True)
 b.close()
