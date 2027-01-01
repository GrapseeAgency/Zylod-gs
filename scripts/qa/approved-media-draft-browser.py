"""Test only disposable files; server's real upload is committed before local response is interrupted."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1' and (db.parent/'public-assets.json').is_file()
tok=json.loads((db.parent/'actors.json').read_text())['merchant'];ro=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
count=lambda:ro.execute("select count(*) from auditLogs where action='public_catalog_asset_filed'").fetchone()[0]
snap=lambda:tuple(ro.execute('select count(*) from '+t).fetchone()[0] for t in ('products','productImages','productVideos','orders','payments'))
expect.set_options(timeout=45000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en';c=b.new_context(viewport={'width':w,'height':820});c.route('**/*',lambda z:z.continue_() if urlsplit(z.request.url).netloc==urlsplit(base).netloc and urlsplit(z.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in z.request.url else z.abort());c.add_cookies([{'url':base,'name':'auth-token','value':tok}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'merchant','userType':'supplier'},'token':tok}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  c.add_init_script("""(()=>{const f=window.fetch;window.fetch=async(...args)=>{const r=await f(...args);if(new URL(r.url).pathname.endsWith('/product-media/file')&&r.ok){await r.arrayBuffer();throw Error('Synthetic lost upload acknowledgement')}return r}})()""")
  assert c.request.patch(base+'/api/profile/language',data={'language':lang}).ok
  p=c.new_page();hits=[];p.on('request',lambda q:hits.append((q.method,urlsplit(q.url).path)));p.goto(base+'/?page=seller-add-product',wait_until='domcontentloaded')
  ui=p.locator('[data-reviewed-public-media]');expect(ui).to_be_visible();n=count();before=snap();kind='photo.jpg' if bn else 'silent.mp4'
  ui.locator('[data-choose-public-asset]').set_input_files(str(db.parent/kind));review=ui.locator('[data-public-asset-review]');expect(review).to_contain_text(kind);expect(ui.locator('[data-file-public-asset]')).to_be_disabled();assert count()==n
  review.get_by_role('checkbox').check();assert count()==n;assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  with p.expect_response(lambda r:urlsplit(r.url).path.endswith('/product-media/file') and r.request.method=='POST') as filed:ui.locator('[data-file-public-asset]').click()
  assert filed.value.status==201;assert count()==n+1;data=json.loads(ro.execute("select metadata from auditLogs where action='public_catalog_asset_filed' order by createdAt desc,id desc limit 1").fetchone()[0]);assert data['ownerId']=='merchant'
  expect(ui.locator('[data-read-public-asset]')).to_be_enabled();assert kind not in p.evaluate("JSON.stringify(Object.entries(sessionStorage))");p.reload(wait_until='domcontentloaded');ui.locator('[data-read-public-asset]').click();orig=ui.locator('[data-public-asset-original]');expect(orig).to_have_attribute('data-public-asset-original',data['assetId']);assert c.request.head(base+data['url']).ok
  assert ('POST','/api/uploads/product-media') not in hits and hits.count(('POST','/api/uploads/product-media/file'))==1 and hits.count(('GET','/api/uploads/product-media/receipt'))==1
  assert snap()==before;orig.locator('[data-use-public-asset]').click();item=p.locator(('img[src="' if bn else 'video[src="')+data['url']+'"]');expect(item).to_have_count(1);assert snap()==before;c.close();print('PASS',w,lang,kind,'select/consent does not publish, one upload, cold original, distinct draft selection, zero listing associations or finance writes',flush=True)
 b.close()
