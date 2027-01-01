"""No microphone, external provider or customer speech. Real app navigation, synthetic browser recognizer."""
import os,re,json,sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();assert re.fullmatch(r'http://127\.0\.0\.1:\d+',base) and re.fullmatch(r'/tmp/zylod-saved-register-[\w-]+/fixture.sqlite',str(db)) and os.getenv('ZYLOD_QA_DISPOSABLE_DB')=='1'
a=json.loads((db.parent/'actors.json').read_text());sql=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True);public=lambda:sql.execute('select id,query,searchCount from popularSearches order by id').fetchall();initial=public();expect.set_options(timeout=30000)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w in (320,360,768,1440):
  bn=w in (320,768);lang='bn' if bn else 'en';auth=w in (360,768);text='নিজস্ব কণ্ঠ '+str(w);revised='সুতা '+str(w)
  c=b.new_context(viewport={'width':w,'height':850});c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  if auth:
   c.add_cookies([{'name':'auth-token','value':a['owner'],'url':base}]);c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'user':{'id':'owner','userType':'buyer'},'isAuthenticated':True,'token':a['owner']}}))+')')
  c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+');window.SpeechRecognition=class{start(){window.fixtureSpeechLanguage=this.lang;this.onstart?.();const row=Object.assign([{transcript:'+json.dumps(text)+'}],{isFinal:true});this.onresult?.({resultIndex:0,results:[row]});this.onend?.()}stop(){}abort(){}}')
  p=c.new_page();p.set_default_timeout(30000);req=[]
  p.on('request',lambda r:req.append((r.method,urlsplit(r.url).path,r.post_data or '',urlsplit(r.url).query)))
  p.goto(base+'/?page=voice-search',wait_until='domcontentloaded');v=p.locator('[data-voice-review-page]');v.locator('[data-voice-start]').click();expect(v.locator('[data-voice-text]')).to_have_value(text);assert p.evaluate('window.fixtureSpeechLanguage')==('bn-BD' if bn else 'en-US')
  v.locator('[data-cancel-voice]').click();expect(v.locator('[data-transcript-review]')).to_have_count(0);assert not any(text in payload or text in query for _,_,payload,query in req);assert not any(m=='POST' and path in ['/api/search/history','/api/search/popular','/api/search/voice'] for m,path,_,_ in req)
  v.locator('[data-voice-start]').click();v.locator('[data-voice-text]').fill(revised)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  if auth:
   with p.expect_response(lambda r:urlsplit(r.url).path=='/api/search/history' and r.request.method=='POST') as ack:
    with p.expect_response(lambda r:urlsplit(r.url).path=='/api/products' and 'search=' in r.url):v.locator('[data-confirm-voice]').click()
   assert ack.value.ok and ack.value.finished() is None
  else:
   with p.expect_response(lambda r:urlsplit(r.url).path=='/api/products' and 'search=' in r.url):v.locator('[data-confirm-voice]').click()
   p.wait_for_function("(q)=>Object.keys(localStorage).some(k=>k.includes('history')&&localStorage.getItem(k).includes(q))",arg=revised)
  assert not any(m=='POST' and path in ['/api/search/popular','/api/search/voice'] for m,path,_,_ in req)
  count=sql.execute("select count(*) from searchHistory where userId='owner' and query=? and searchType='voice'",(revised,)).fetchone()[0];assert count==(1 if auth else 0),(w,count)
  assert sql.execute('select count(*) from searchHistory where query=?',(text,)).fetchone()[0]==0;assert public()==initial;c.close();print('PASS',w,lang,'reviewed speech, cancel sends no query, chosen edit reaches catalog, exact account/device-only history, no public submission.',flush=True)
 b.close()
