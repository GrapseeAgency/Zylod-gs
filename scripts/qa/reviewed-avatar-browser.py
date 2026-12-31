"""Real public photo review/replacement/removal; synthetic generated pixels, loopback only."""
import io,json,os,re,sqlite3,sys,uuid
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();db=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-avatar-ui-[\w-]+\.sqlite',str(db)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-avatar-ui-'):raise ValueError('Synthetic avatar fixture only')
actors=json.loads(f.read_text());conn=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
def png(color):
 b=io.BytesIO();Image.new('RGB',(42,24),color).save(b,'PNG');return b.getvalue()
red=png('red');blue=png('blue');src=lambda buf:{'name':'unshared-input-name.png','mimeType':'image/png','buffer':buf}
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn,landed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  a=actors[str(w)];ctx=browser.new_context(viewport={'width':w,'height':860});ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':a['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
  ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':a['id'],'userType':'buyer'},'token':a['token']}}))+')')
  p=ctx.new_page();p.set_default_timeout(16000);t=lambda n:p.get_by_test_id('avatar-'+n);api=base+'/api/profile/photo';records={'writes':[],'reads':[]}
  def intercept(r):
   req=r.request;key=req.headers.get('idempotency-key')
   if req.method in ['POST','DELETE']:
    assert req.headers.get('x-profile-owner')==a['id'];records['writes'].append((req.method,key))
    if len(records['writes'])==1:
     if landed:
      rr=r.fetch();assert rr.status==201,rr.text()
     return r.abort()
   elif key:records['reads'].append(key);assert req.method=='GET' and not req.post_data
   r.continue_()
  p.route(api,intercept)
  def review(b):t('file').set_input_files(src(b));expect(t('review')).to_be_visible();t('agree').check()
  def external(b,c):
   r=ctx.request.post(api,headers={'Idempotency-Key':str(uuid.uuid4())},multipart={'photo':src(b),'expectedRevision':str(c['revision']),'expectedAvatarUrl':c['avatarUrl'] or '','publishAsPublicAvatar':'true'});assert r.status==201,r.text();return r.json()['data']
  try:
   p.goto(base+'/?page=buyer-profile',wait_until='domcontentloaded');p.get_by_role('button',name=re.compile('Change profile photo|প্রোফাইল ছবি পরিবর্তন|প্রোফাইলের ছবি',re.I)).click()
   expect(t('manager')).to_be_visible();expect(t('manager')).to_have_attribute('lang','bn' if bn else 'en')
   review(red);t('cancel').click();assert not records['writes'];review(red);t('submit').click();expect(t('pending')).to_be_visible()
   saved=p.evaluate("Object.entries(localStorage).filter(x=>x[0].startsWith('zylod:public-avatar:')).map(x=>JSON.parse(x[1]))");assert len(saved)==1 and sorted(saved[0])==['basisHash','digest','key','op','revision'];key=saved[0]['key']
   p.reload(wait_until='domcontentloaded')
   if not landed:
    expect(t('discard')).to_be_visible();t('file').set_input_files(src(blue));expect(t('error')).to_be_visible();assert not t('review').count();review(red);t('submit').click()
   expect(t('receipt')).to_be_visible();assert records['reads']==[key] and records['writes']==[('POST',key)]*(1 if landed else 2)
   c=ctx.request.get(api).json()['data'];assert c['revision']==1;first=c['avatarUrl'];assert ctx.request.get(base+first).ok
   t('remove').click();t('agree').check();new=external(blue,c);t('submit').click();expect(t('error')).to_be_visible();assert ctx.request.get(api).json()['data']['avatarUrl']==new['result']['avatarUrl']
   assert ctx.request.get(base+first).status==404 and ctx.request.get(api,headers={'Idempotency-Key':key}).json()['data']['result']['avatarUrl']==first
   t('remove').click();t('agree').check();t('submit').click();expect(t('receipt')).to_be_visible();assert ctx.request.get(api).json()['data']['revision']==3 and ctx.request.get(base+new['result']['avatarUrl']).status==404
   assert conn.execute('select count(*) from profileAvatarFilings where userId=?',(a['id'],)).fetchone()[0]==3;assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');print('PASS',w,'BN' if bn else 'EN','real buyer entry, cancel/preview, lost ack and read-only key recovery, changed-file reselect rejected, stale removal refused, retired JPEG gone.')
  finally:ctx.close()
 browser.close()
assert all(conn.execute('select count(*) from '+t).fetchone()[0]==0 for t in ['orders','payments','walletTransactions','driverShipmentPhotos'])
