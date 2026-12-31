import io,json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];fixture=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-tax-reference-register-ui[\w-]*\.sqlite',str(db)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-tax-editor-'):raise ValueError('Synthetic local certificate register only')
a=json.loads(fixture.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);api=base+'/api/profile/tax/documents/filings'
def img(color):
 s=io.BytesIO();Image.new('RGB',(5,5),color).save(s,'PNG');return {'name':'SYNTHETIC-name-not-for-storage.png','mimeType':'image/png','buffer':s.getvalue()}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  lang='bn' if bn else 'en';u=a[str(w)];ctx=b.new_context(viewport={'width':w,'height':850});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);ctx.add_init_script('if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'supplier'},'token':u['token']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  writes=[];reads=[];p=ctx.new_page();p.set_default_timeout(15000);T=p.get_by_test_id
  def intercept(r):
   k=r.request.headers.get('idempotency-key')
   if r.request.method=='GET':
    if k:assert not r.request.post_data;reads.append(k)
   else:
    assert k and 'multipart/form-data' in r.request.headers['content-type'];raw=r.request.post_data_buffer;assert b'preservePreviousEvidence' in raw and u['id'].encode() in raw and b'SYNTHETIC-name' not in raw
    writes.append(k)
    if len(writes)==1:
     if landed:assert r.fetch().status==201
     return r.abort()
   r.continue_()
  ctx.route(api,intercept)
  def pick(color):
   T('cert-file').set_input_files(img(color));T('cert-review').click();expect(T('cert-send')).to_be_disabled();T('cert-ack').check()
  try:
   p.goto(base+'/?page=seller-verification-upload&docType=tin_certificate',wait_until='domcontentloaded');T('open-tax-certificate-register').click();expect(T('cert-file')).to_be_visible()
   pick('red');T('cert-cancel').click();assert not writes;pick('red');T('cert-send').click();expect(T('cert-error')).to_be_visible()
   assert p.evaluate("async owner=>{const db=await new Promise((ok,no)=>{const q=indexedDB.open('zylod-private-tax-originals');q.onsuccess=()=>ok(q.result);q.onerror=no});try{const r=await new Promise(ok=>{const q=db.transaction('originals').objectStore('originals').get('certificate:'+owner);q.onsuccess=()=>ok(q.result)});return !r.signer.extractable&&!JSON.stringify(r).includes('SYNTHETIC-name')&&!Object.values(r).some(i=>i instanceof Blob||i instanceof ArrayBuffer)}finally{db.close()}}",u['id'])
   p.close();p=ctx.new_page();p.set_default_timeout(15000);T=p.get_by_test_id;p.goto(base+'/?page=tax-information',wait_until='domcontentloaded')
   if not landed:
    expect(T('cert-pending')).to_be_visible();pick('blue');T('cert-send').click();expect(T('cert-error')).to_be_visible();assert len(writes)==1;pick('red');T('cert-send').click()
   expect(T('cert-original')).to_be_visible();assert reads==[writes[0]] and len(writes)==(1 if landed else 2) and len(set(writes))==1
   pinfo=conn.execute('select id,verificationStatus from supplierProfiles where userId=?',(u['id'],)).fetchone();rows=conn.execute('select id,status,fileName from sellerVerificationDocuments where supplierId=?',(pinfo[0],)).fetchall()
   assert len(rows)==23 and len([x for x in rows if x[1]=='verified'])==22 and pinfo[1]!='approved';new=[x for x in rows if x[1]=='pending'];assert len(new)==1 and new[0][2]=='Tax certificate';expect(T('cert-original')).to_contain_text(new[0][0]);assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert conn.execute('select count(*) from taxCertificateFilings where userId=?',(u['id'],)).fetchone()[0]==1
   print('PASS',w,lang,'seller-private typed handoff, explicit image review, original after interrupted tab, changed file refused before any second upload, exactly one new pending certificate and 22 existing verified records retained.',flush=True)
  finally:ctx.close()
 b.close()
assert conn.execute('select count(*) from orders').fetchone()[0]==0
