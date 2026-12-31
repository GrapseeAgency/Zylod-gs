"""Real first submits, interrupted connections and read-only receipt checks. Disposable only."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit,urlencode
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];dbpath=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
fixture=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-checkout-receipt-browser[\w-]*\.sqlite',str(dbpath)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-receipt-browser-'):
 raise ValueError('Disposable loopback + fixture required')
db=sqlite3.connect('file:'+str(dbpath)+'?mode=ro',uri=True)
def filed(x):
 return list(db.execute('select orderNumber,totalAmount,paymentStatus,checkoutKey from orders where buyerId=?',(x['id'],)))
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for x in json.loads(fixture.read_text()):
  direct=x['direct'];bn=x['bn'];placed=x['committed'];width=x['width']
  route='/api/orders'+('/create-direct' if direct else '');writer=base+route+'/reviewed-address';reader=base+route+'/receipt'
  attempt='qa-checkout-'+str(width)
  dest=base+'/?'+urlencode({'page':'buy-now','productId':x['productId'],'quantity':'1.25'} if direct else {'page':'checkout','cartItems':x['cartItemId'],'attempt':attempt})
  with browser.new_context(viewport={'width':width,'height':880}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':x['token']}])
   assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   auth={'version':0,'state':{'isAuthenticated':True,'token':x['token'],'user':{'id':x['id'],'userType':'buyer','isEmailVerified':True}}}
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps(auth))+')')
   counts={'write':0,'read':0};record={}
   def send(r):
    counts['write']+=1
    key=r.request.headers['idempotency-key'];body=r.request.post_data
    line=json.loads(body);assert line['shippingAddressId']==x['addressId'] and line['expectedShippingAddressRevision'].startswith('adr1:') and line['paymentMethod']=='cod'
    assert (line if direct else line['items'][0])['quantity']==1.25
    if 'key' not in record:
     record.update(key=key,body=body)
     if placed:
      ack=r.fetch();assert ack.status==201,ack.text()
     r.abort()
    else:
     assert key==record['key'] and body==record['body'];r.continue_()
   c.route(writer,send)
   def read(r):
    counts['read']+=1
    assert r.request.headers['idempotency-key']==record['key'] and r.request.post_data==record['body']
    r.continue_()
   c.route(reader,read)
   p=c.new_page();p.set_default_timeout(18000)
   try:
    p.goto(dest,wait_until='domcontentloaded')
    p.locator('label:has(input[name="'+('buy-now-pay' if direct else 'checkout-pay')+'"])').last.click()
    p.locator('label:has(input[type=checkbox])').last.click()
    p.get_by_role('button',name=re.compile(r'^(Place Order|অর্ডার (দিন|করুন|দাখিল করুন))',re.I)).first.click()
    check=p.get_by_role('button',name='আগের রসিদ খুঁজুন' if bn else 'Check original receipt',exact=True)
    expect(check).to_be_enabled()
    assert len(filed(x))==int(placed)
    p.reload(wait_until='domcontentloaded');expect(check).to_be_enabled()
    assert counts=={'write':1,'read':0} and p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    with p.expect_response(lambda r:r.url==reader) as observed:check.click()
    assert observed.value.status==(200 if placed else 404) and counts=={'write':1,'read':1}
    if not placed:
     missing=p.get_by_role('heading',name='এখনো রসিদ নথিভুক্ত নেই' if bn else 'No receipt recorded yet');expect(missing).to_be_visible()
     assert not filed(x) and p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
     expect(p.get_by_text(x['productId'],exact=True)).to_be_visible()
     with p.expect_response(lambda r:r.url==writer) as submitted:p.get_by_role('button',name='ঠিক এই অর্ডারটি জমা দিন' if bn else 'Submit this same order',exact=True).click()
     assert submitted.value.status==201
    rows=filed(x);assert len(rows)==1 and rows[0][1:]==(19.06,'unpaid',record['key']),rows
    expect(p.get_by_text(re.compile(re.escape(rows[0][0]))).first).to_be_visible()
    if placed:
     expect(p.get_by_role('heading',name='অর্ডারের আগের রসিদ' if bn else 'Original order receipt')).to_be_visible()
     p.get_by_role('button',name='অর্ডারের বর্তমান অবস্থা দেখুন' if bn else 'Open current order').click()
     order_id=db.execute('select id from orders where buyerId=?',(x['id'],)).fetchone()[0]
     p.wait_for_url(lambda u:'page=order-detail' in u and order_id in u)
    assert list(db.execute('select status,amount from payments where orderId=(select id from orders where buyerId=?)',(x['id'],)))==[('pending',19.06)]
    assert counts=={'write':1 if placed else 2,'read':1}
    print(f'PASS {width} {"BN" if bn else "EN"} {"direct" if direct else "selected"}: {"committed before connection loss, read-only original" if placed else "unknown lookup wrote nothing; buyer explicitly submitted same key"}; one unpaid ৳19.06 COD order.')
   except Exception:
    print('FAILED',width,direct,'visible labels:',p.locator('body').inner_text()[-1900:]);raise
 browser.close()
