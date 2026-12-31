import json,os,re,sqlite3,sys,time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-funding-original-ui[\w-]*\.sqlite',str(db)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-funding-report-browser-'):raise ValueError('Local synthetic funding only')
conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);api=base+'/api/wallet/topup/filings'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for x in json.loads(f.read_text()):
  w=x['w'];bn=w in [320,768];lang='bn' if bn else 'en';landed=w in [320,1440];u=x['id'];private='synthetic-remit-'+str(w)+'-1234'
  if w==768:time.sleep(61)
  with b.new_context(viewport={'width':w,'height':835}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());c.add_cookies([{'url':base,'name':'auth-token','value':x['token']}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u,'userType':'buyer'},'token':x['token']}}))+');localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+')')
   writes=[];reads=[];p=c.new_page();p.set_default_timeout(18000);T=p.get_by_test_id
   def intercept(r):
    key=r.request.headers.get('idempotency-key')
    if r.request.method=='GET':
     if key: assert not r.request.post_data;reads.append(key)
    else:
     cmd=r.request.post_data_json;assert key and cmd['ownerId']==u and cmd['confirmAlreadyTransferred'];writes.append((key,cmd))
     if len(writes)==1:
      if landed:assert r.fetch().status==201
      return r.abort()
    r.continue_()
   c.route(api,intercept)
   def edit(ref):
    T('fund-amount').fill('৫০.২৫' if bn else '50.25');T('fund-method').select_option('Nagad');T('fund-reference').fill(ref);T('fund-review').click();expect(T('fund-send')).to_be_disabled();T('fund-ack').check()
   p.goto(base+'/?page=add-money',wait_until='domcontentloaded');expect(T('fund-record')).to_have_count(20);T('fund-more').click();expect(T('fund-record')).to_have_count(40);T('fund-more').click();expect(T('fund-record')).to_have_count(43);T('fund-record').last.click();expect(T('fund-detail')).to_contain_text('report-'+str(w)+'-00');expect(T('fund-detail')).to_contain_text('মিলে যাওয়া ওয়ালেট জমা নিশ্চিত নয়' if bn else 'No matching denominated wallet credit');assert 'PRIVATE-STAFF-NOTE' not in p.locator('body').inner_text()
   T('fund-filter').select_option('credited');expect(T('fund-record')).to_have_count(6);T('fund-filter').select_option('all')
   T('fund-amount').fill('50.251');T('fund-method').select_option('Nagad');T('fund-reference').fill(private);expect(T('fund-review')).to_be_disabled();edit(private);T('fund-cancel').click();assert not writes;edit(private);T('fund-send').click();expect(T('fund-error')).to_be_visible()
   assert p.evaluate("async o=>{const d=await new Promise(ok=>{const q=indexedDB.open('zylod-private-funding-originals');q.onsuccess=()=>ok(q.result)});try{const x=await new Promise(ok=>{const q=d.transaction('refs').objectStore('refs').get(o);q.onsuccess=()=>ok(q.result)});return !x.signer.extractable&&!JSON.stringify(x).includes('synthetic-remit')&&!JSON.stringify(x).includes('50.25')}finally{d.close()}}",u)
   p.close();p=c.new_page();p.set_default_timeout(18000);T=p.get_by_test_id;p.goto(base+'/?page=add-money',wait_until='domcontentloaded')
   if not landed:
    expect(T('fund-pending')).to_be_visible();edit('other-'+str(w)+'-1234');T('fund-send').click();expect(T('fund-error')).to_be_visible();assert len(writes)==1;edit(private);T('fund-send').click()
   expect(T('fund-original')).to_contain_text('••••1234');T('fund-original').get_by_role('button').click();expect(T('fund-detail')).to_contain_text('মিলে যাওয়া ওয়ালেট জমা নিশ্চিত নয়' if bn else 'No matching denominated wallet credit');assert reads==[writes[0][0]] and len(writes)==(1 if landed else 2) and all(p==writes[0] for p in writes)
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert conn.execute('select count(*) from walletFundingFilings where userId=?',(u,)).fetchone()[0]==1;assert conn.execute('select count(*) from walletTopups where userId=?',(u,)).fetchone()[0]==44
   print('PASS',w,lang,'43 prior owner records, credited label vs no matched posting, exact Bangla/ASCII funding report and original after closure, differing same-suffix report blocked before retry, one pending report no wallet or transfer.',flush=True)
 b.close()
for t in ('wallets','walletTransactions','orders','payments','outboundTransferRecords'):assert conn.execute('select count(*) from '+t).fetchone()[0]==0
