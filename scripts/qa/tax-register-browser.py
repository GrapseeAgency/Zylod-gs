import json,os,re,sqlite3,sys,time,uuid
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];fixture=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-tax-reference-register-ui[\w-]*\.sqlite',str(db)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-tax-editor-'):raise ValueError('Synthetic local tax register only')
a=json.loads(fixture.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);api=base+'/api/profile/tax'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  if w==768:time.sleep(61)
  lang='bn' if bn else 'en';u=a[str(w)];ctx=b.new_context(viewport={'width':w,'height':850});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);ctx.add_init_script('if(!localStorage.getItem("b2b-auth-storage"))localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':'supplier'},'token':u['token']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
  writes=[];reads=[];p=ctx.new_page();p.set_default_timeout(20000);T=p.get_by_test_id
  def intercept(r):
   k=r.request.headers.get('idempotency-key')
   if r.request.method=='GET':
    if k:assert not r.request.post_data;reads.append(k)
   else:
    c=r.request.post_data_json;assert k and c['ownerId']==u['id'] and c['acceptVerificationReview'];writes.append((k,c))
    if len(writes)==1:
     if landed:assert r.fetch().status==201
     return r.abort()
   r.continue_()
  ctx.route(api,intercept)
  def edit(number):
   T('tax-edit').click();T('tax-input').fill(number);T('tax-review').click();expect(T('tax-file')).to_be_disabled();T('tax-ack').check()
  try:
   p.goto(base+'/?page=account-settings',wait_until='domcontentloaded');expect(p.locator('html')).to_have_attribute('lang',lang);p.locator('main').get_by_role('button',name='বিলিং ও কর' if bn else 'Billing & Tax',exact=True).click();T('account-tax-register').click();expect(T('tax-status')).to_contain_text('••••A122');assert 'opaque-private-A122' not in p.locator('body').inner_text()
   expect(T('tax-doc')).to_have_count(20);T('tax-more').click();expect(T('tax-doc')).to_have_count(22);T('tax-doc').last.get_by_role('button').click();expect(T('tax-document-detail')).to_contain_text('fixture-tax-'+str(w)+'-00');assert 'private-name-not-for-ui' not in p.locator('body').inner_text()
   digits='১২৩৪৫৬৭৮৪৩২১' if bn else '123456784321';edit(digits);T('tax-cancel').click();assert not writes;edit(digits);T('tax-file').click();expect(T('tax-pending')).to_be_visible();q=p.evaluate("""async id=>{const d=await new Promise((a,b)=>{const q=indexedDB.open('zylod-private-tax-originals');q.onsuccess=()=>a(q.result);q.onerror=b});try{const r=await new Promise((a,b)=>{const q=d.transaction('originals').objectStore('originals').get(id);q.onsuccess=()=>a(q.result);q.onerror=b});return {nonextractable:!r.signer.extractable,record:JSON.stringify(r)}}finally{d.close()}}""",u['id']);assert q['nonextractable'] and digits not in q['record'] and '123456784321' not in q['record'] and 'opaque-private' not in q['record']
   p.close();p=ctx.new_page();p.set_default_timeout(20000);T=p.get_by_test_id;p.goto(base+'/?page=tax-information',wait_until='domcontentloaded')
   if not landed:
    expect(T('tax-edit')).to_be_enabled();edit('999999994321');T('tax-file').click();expect(T('tax-error')).to_be_visible();T('tax-cancel').click();assert len(writes)==1;edit(digits);T('tax-file').click()
   expect(T('tax-original')).to_contain_text('••••4321');assert reads==[writes[0][0]] and all(row==writes[0] for row in writes);assert len(writes)==(1 if landed else 2)
   edit('999999994321');v=ctx.request.get(api).json()['data'];cmd={'ownerId':u['id'],'supplierProfileId':v['supplierProfileId'],'expected':v['basis'],'taxId':'666666664321','acceptVerificationReview':True};assert ctx.request.patch(api,headers={'Idempotency-Key':str(uuid.uuid4())},data=cmd).status==201
   T('tax-file').click();expect(T('tax-error')).to_be_visible();assert conn.execute('select count(*) from taxReferenceFilings where userId=?',(u['id'],)).fetchone()[0]==2
   T('tax-guide').click();expect(T('real-tax-guide')).to_be_visible();assert all(x not in T('real-tax-guide').inner_text() for x in ['7.5%','15%','5%']);T('guide-register').click();expect(T('tax-status')).to_be_visible();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   print('PASS',w,lang,'actual billing-to-tax register, 22 owner documents, source detail, masked reviewed amendment/original after tab closure, same-suffix changed entry refused, stale writer refused, guide contains no invented tax rates.',flush=True)
  finally:ctx.close()
 b.close()
assert not conn.execute('select count(*) from payments').fetchone()[0]
