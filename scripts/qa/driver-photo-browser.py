"""Two private shipment webpages and a generated geometric JPEG. No private source images or provider."""
import io,json,os,re,sqlite3,sys,time
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-delivery-chat-browser-photo-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-delivery-chat-browser-'):raise ValueError('Dedicated local private-photo fixture only')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
nochange=lambda:{t:db.execute('select * from '+t).fetchall() for t in ('orders','subOrders','payments','walletTransactions','orderTracking','buyerGoodsReceipts','notifications')}
before=nochange();buf=io.BytesIO();im=Image.new('RGB',(41,19),(84,112,229));exif=Image.Exif();exif[274]=6;exif[315]='local synthetic tester';im.save(buf,format='JPEG',exif=exif);inputfile={'name':'synthetic-private-original.jpg','mimeType':'image/jpeg','buffer':buf.getvalue()}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for width,bn,committed in [(320,True,True),(360,False,False),(768,True,False),(1440,False,True)]:
  w=lambda a,b:b if bn else a
  sub='s-'+str(width);order='o-'+str(width);api=base+'/api/delivery/orders/'+order+'/proof';note=w('Warehouse carton at dock','গুদামের কার্টন')+' '+str(width);counts={'write':0,'read':0};orig={};served=[]
  def setup(role):
   u=actors[str(width)][role];ctx=b.new_context(viewport={'width':width,'height':860})
   ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort());ctx.add_cookies([{'url':base,'name':'auth-token','value':u['token']}]);assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':u['id'],'userType':role},'token':u['token']}}))+')');p=ctx.new_page();p.set_default_timeout(18000);return ctx,p
  driver,d=setup('driver');buyer,p=setup('buyer')
  def ack(r):
   if r.request.method=='POST':
    counts['write']+=1;k=r.request.headers['idempotency-key']
    if not orig:
     orig['key']=k
     if committed:
      x=r.fetch();assert x.status==201;orig['id']=x.json()['data']['id']
     return r.abort()
    assert k==orig['key']
   elif r.request.headers.get('idempotency-key'):
    counts['read']+=1;assert r.request.method=='GET' and not r.request.post_data and r.request.headers['idempotency-key']==orig['key']
   r.continue_()
  try:
   driver.route(api+'?*',ack)
   d.goto(base+'/?page=delivery-chat',wait_until='domcontentloaded');d.get_by_role('button',name=w('Private shipment photos','চালানের ব্যক্তিগত ছবি'),exact=True).click();expect(d.get_by_role('heading',name=w('File a shipment photo','চালানের ছবি জমা দিন'),exact=True)).to_be_visible()
   p.goto(base+'/?page=shipping-tracker&orderId='+order,wait_until='domcontentloaded');p.get_by_role('button',name=w('Private shipment photos','চালানের ব্যক্তিগত ছবি'),exact=True).click();expect(p.get_by_text(w('No driver-filed photos are available to this account for this shipment.','এই চালানে এই হিসাবের জন্য চালকের জমা দেওয়া কোনো ছবি নেই।'),exact=True)).to_be_visible();expect(p.locator('input[type=file]')).to_have_count(0)
   def review():
    d.locator('input[type=file]').set_input_files(inputfile);d.get_by_role('textbox',name=w('Optional photo note','ছবির নোট (ঐচ্ছিক)'),exact=True).fill(note);d.get_by_role('button',name=w('Review selected photo','নির্বাচিত ছবি পর্যালোচনা'),exact=True).click()
    expect(d.get_by_role('img',name=w('Local selected photo; not yet filed','ডিভাইসে নির্বাচিত ছবি; এখনও জমা হয়নি'),exact=True)).to_be_visible()
   review();assert db.execute('select count(*) from driverShipmentPhotos where subOrderId=?',(sub,)).fetchone()[0]==0
   d.get_by_role('button',name=w('Cancel review','পর্যালোচনা বাতিল'),exact=True).click();review();d.get_by_role('button',name=w('Confirm photo filing','ছবি জমা নিশ্চিত করুন'),exact=True).click();check=d.get_by_role('button',name=w('Check original photo filing','ছবির মূল নথি যাচাই করুন'),exact=True);expect(check).to_be_visible()
   assert note not in d.evaluate('JSON.stringify(localStorage)') and inputfile['name'] not in d.evaluate('JSON.stringify(localStorage)')
   d.reload(wait_until='domcontentloaded');check.click()
   if not committed:review();d.get_by_role('button',name=w('Confirm photo filing','ছবি জমা নিশ্চিত করুন'),exact=True).click()
   expect(d.get_by_role('heading',name=w('Original photo receipt','ছবির মূল রসিদ'),exact=True)).to_be_visible();assert counts=={'write':1 if committed else 2,'read':1}
   p.get_by_role('button',name=w('Refresh photos','ছবি হালনাগাদ করুন'),exact=True).click();expect(p.get_by_text(note,exact=True)).to_be_visible();op=p.get_by_role('button',name=w('Open private photo','ব্যক্তিগত ছবি খুলুন'),exact=True)
   with p.expect_response(lambda r:'/content?' in r.url and r.request.method=='GET') as photo:op.click()
   response=photo.value;assert response.status==200 and response.headers['content-type']=='image/jpeg' and 'no-store' in response.headers['cache-control']
   image=p.get_by_role('img',name=re.compile(w('Filed shipment photo','চালানের নথিভুক্ত ছবি')));expect(image).to_be_visible();assert image.evaluate('i=>[i.naturalWidth,i.naturalHeight,i.src.startsWith("blob:")]')==[19,41,True]
   read=Image.open(io.BytesIO(response.body()));assert not read.getexif();assert db.execute('select count(*) from driverShipmentPhotos where subOrderId=?',(sub,)).fetchone()[0]==1
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and d.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   if width==1440:
    print('Waiting for real UI grant expiry; no clock change.');expect(image).to_have_count(0,timeout=125000);expect(p.get_by_text('Photo access expired or is no longer authorized. Refresh the photo list to request current access.',exact=True)).to_be_visible()
    p.get_by_role('button',name='Refresh photos',exact=True).click();op.click();expect(image).to_be_visible()
   p.get_by_role('button',name=w('Close image','ছবি বন্ধ করুন'),exact=True).click();expect(image).to_have_count(0)
   print('PASS',width,'BN' if bn else 'EN','real driver review/cancel/upload, original recovery, buyer private normalized photo, narrow layout.')
  finally:driver.close();buyer.close()
 b.close()
assert before==nochange()
