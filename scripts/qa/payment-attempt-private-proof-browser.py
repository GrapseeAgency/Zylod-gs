"""Private synthetic image/notes only. Never submits a payment decision or verifies settlement."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-private-proof-[\w-]+/fixture.sqlite',str(db)):raise ValueError('Disposable localhost required')
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
finance=lambda:tuple(sql.execute('SELECT * FROM '+t+' ORDER BY id').fetchall() for t in ['orders','payments','walletTransactions','escrowAccounts','wallets'])
snap=finance();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 def context(w,who,lang):
  c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  c.add_cookies([{'name':'auth-token','value':a[who],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':who,'userType':'admin' if who=='reviewer' else 'buyer'},'token':a[who]}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')');return c
 for w in [320,360,768,1440]:
  lang='bn' if w in [320,768] else 'en';bn=lang=='bn';c=context(w,'owner',lang);p=c.new_page();p.set_default_timeout(30000)
  target='browser-'+str(w);url=base+'/api/payments/attempts/'+target+'/proof?orderId=private-proof-order';post=[];reads=[]
  # Drop only the acknowledgement, not the multipart body: CDP route.fetch cannot
  # reconstruct a selected browser File. The native request still reaches Next.
  if w in [320,1440]:
   p.add_init_script("""(() => { const send=window.fetch.bind(window);window.fetch=async function(input,init){ const res=await send(input,init);if(init?.method==='POST'&&new URL(input,location.href).href===TARGET){ window.__landedEvidenceStatus=res.status;if(res.status===201)throw new TypeError('synthetic acknowledgement loss') }return res }})()""".replace('TARGET',json.dumps(url)))
  def observe(req):
   if req.url!=url:return
   if req.method=='POST':post.append(req.headers.get('idempotency-key'));assert post[-1]
   if req.method=='GET' and 'idempotency-key' in req.headers:reads.append(req.headers['idempotency-key'])
  p.on('request',observe);p.goto(base+'/?page=payment-pending',wait_until='domcontentloaded');p.locator('[data-attempt-id="'+target+'"]').click();p.locator('[data-open-attempt-proof]').click();panel=p.locator('[data-private-proof-panel]')
  msg='Synthetic redacted evidence '+str(w);panel.locator('[data-proof-note]').fill(msg)
  if w!=360:panel.locator('[data-proof-file]').set_input_files(str(db.parent/'synthetic.jpg'))
  panel.locator('[data-preview-proof]').click();expect(panel.locator('[data-file-proof]')).to_be_disabled();assert not post
  assert sql.execute('SELECT COUNT(*) FROM paymentAttemptProofs WHERE attemptId=?',(target,)).fetchone()[0]==0
  panel.locator('[data-proof-consent]').check();panel.locator('[data-file-proof]').click()
  if w in [320,1440]:
   expect(panel.get_by_role('alert')).to_be_visible();assert p.evaluate("window.__landedEvidenceStatus")==201,p.evaluate("window.__landedEvidenceStatus");panel.locator('[data-recover-proof]').click()
  r=panel.locator('[data-private-proof-receipt]');expect(r).to_contain_text(msg)
  assert len(post)==1
  if w in [320,1440]:assert reads==[post[0]]
  assert not p.evaluate("Object.values(sessionStorage).join(' ').includes("+json.dumps(msg)+")")
  if w==360:expect(r.get_by_role('link')).to_have_count(0)
  else:
   href=r.get_by_role('link').get_attribute('href');image=c.request.get(base+href);assert image.status==200 and image.headers['content-type']=='image/jpeg' and image.headers['cache-control']=='private, no-store'
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert finance()==snap;c.close();print('PASS buyer',w,lang,'review before filing, once only, private receipt, no money changed',flush=True)
 c=context(768,'reviewer','en');p=c.new_page();p.set_default_timeout(30000);p.goto(base+'/?page=admin-payments',wait_until='domcontentloaded');p.get_by_role("row").filter(has_text="FIXTURE-browser-320").get_by_role("button",name="Decide").click();p.locator('[data-review-attempt="browser-320"]:visible').click();p.locator('[data-open-attempt-proof]').click()
 r=p.locator('[data-private-proof-receipt]');expect(r).to_contain_text('Synthetic redacted evidence 320');href=r.get_by_role('link').get_attribute('href');assert '/api/admin/payments/browser-320/buyer-proof/image' in href and c.request.get(base+href).status==200;assert finance()==snap;c.close();print('PASS admin viewed private buyer evidence from the real decision dialog without verifying payment or changing orders.',flush=True)
 b.close()
