"""Synthetic draft and separate anonymous public read; real seller create/edit and DB comparisons."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1' and (db.parent/'structured-specs.json').is_file()
tok=json.loads((db.parent/'actors.json').read_text())['merchant'];id=json.loads((db.parent/'structured-specs.json').read_text())['id'];ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);entries=lambda:ro.execute('select id,specName,specValue,sortOrder from productSpecifications where productId=? order by sortOrder,id',(id,)).fetchall()
expect.set_options(timeout=45000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en';c=b.new_context(viewport={'width':w,'height':820});c.route('**/*',lambda z:z.continue_() if urlsplit(z.request.url).netloc==urlsplit(base).netloc and urlsplit(z.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in z.request.url else z.abort());c.add_cookies([{'url':base,'name':'auth-token','value':tok}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':tok}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  assert c.request.patch(base+'/api/profile/language',data={'language':lang}).ok
  p=c.new_page();p.goto(base+'/?page=seller-edit-product&productId='+id,wait_until='domcontentloaded');ui=p.locator('[data-specification-fields]');expect(ui).to_be_visible();old=entries();assert len(old)<=1
  if not old:ui.locator('[data-add-specification]').click()
  row=ui.locator('[data-specification-row="0"]');row.locator('[data-spec-name]').fill('উপাদান');v='পরীক্ষার পাট '+str(w);row.locator('[data-spec-value]').fill(v)
  p.locator('[data-preview-listing-edit]').click();rev=p.locator('[data-exact-edit-review]');expect(rev.locator('[data-edit-specs-summary]')).to_contain_text(v);assert entries()==old;rev.locator('[data-cancel-listing-edit]').click();expect(row.locator('[data-spec-value]')).to_have_value(v)
  p.locator('[data-preview-listing-edit]').click();expect(rev).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  with p.expect_response(lambda r:r.request.method=='PATCH' and urlsplit(r.url).path.endswith('/reviewed')) as result:rev.locator('[data-submit-listing-edit]').click()
  assert result.value.status==200,result.value.text();now=entries();assert len(now)==1 and now[0][1:]==('উপাদান',v,0) and (not old or old[0][0]==now[0][0])
  assert c.request.get(base+'/api/products/'+id+'/specifications').status==404;c.close();print('PASS',w,lang,'real ordered specification edit, preview/cancel no mutation, stable DB identity and withdrawn public sheet remains unavailable.',flush=True)
 b.close()
