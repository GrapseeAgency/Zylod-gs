"""Buyer-to-store inquiry handoff on the real public pages. Disposable loopback only."""
import json,os,re,sys,uuid,time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
fixture=Path(sys.argv[1]).resolve(); base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-storefront-browser-') or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Dedicated loopback storefront fixture required')
f=json.loads(fixture.read_text());buyer=f['buyer'];sellers=f['sellers']
def browsing(ctx,bn):
 ctx.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+')')
 ctx.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,360,768,1440]:
  bn=width in (360,1440);label='সরবরাহকারীকে ব্যক্তিগত প্রশ্ন করুন' if bn else 'Ask the seller privately'
  any_support=[]
  for index,route in enumerate(['supplier-products','seller-storefront']):
   seller=sellers[(index+int(bn))%2];url=base+'/?page='+route+'&supplierId='+seller['id']
   ctx=b.new_context(viewport={'width':width,'height':840});browsing(ctx,bn)
   ctx.add_cookies([{'url':base,'name':'auth-token','value':buyer['token']}]);ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':buyer['token'],'user':{'id':buyer['id'],'userType':'buyer'}}}))+')')
   assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'},timeout=120000).ok
   p=ctx.new_page();p.set_default_timeout(90000);p.on('request',lambda r:any_support.append(r.url) if '/api/support/chat' in r.url else None)
   p.goto(url,wait_until='domcontentloaded',timeout=180000)
   btn=p.get_by_role('button',name=label,exact=True);btn.focus();p.keyboard.press('Enter')
   dialog=p.get_by_role('dialog');expect(dialog).to_contain_text(seller['name'])
   sub='Local catalog '+uuid.uuid4().hex[:10];msg='এই সরবরাহকারীর মোড়কের ন্যূনতম পরিমাণ কত?' if bn else 'What is the minimum quantity for your packaging service?'
   dialog.locator('#private-ask-subject').fill(sub);dialog.locator('#private-ask-message').fill(msg)
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),(width,route,p.evaluate("Array.from(document.querySelectorAll('*')).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,120),right:Math.round(e.getBoundingClientRect().right)})).filter(e=>e.right>innerWidth+2).sort((a,b)=>b.right-a.right).slice(0,10)"))
   submit=dialog.get_by_role('button',name='ব্যক্তিগত অনুসন্ধান পাঠান' if bn else 'Send private inquiry')
   with p.expect_response(lambda r:urlparse(r.url).path=='/api/queries' and r.request.method=='POST') as created:
    submit.focus();p.keyboard.press('Enter')
   response=created.value
   if response.status==429:
    # The route permits five new questions per minute. Respect the normal
    # server interval; the UI retains the same question and operation key.
    time.sleep(int(response.headers.get('retry-after','60'))+1)
    with p.expect_response(lambda r:urlparse(r.url).path=='/api/queries/receipt' and r.request.method=='GET') as original:
     dialog.locator('[data-read-inquiry-original]').click()
    assert original.value.status==404 and original.value.request.headers.get('idempotency-key')==response.request.headers.get('idempotency-key')
    retry=dialog.get_by_role('button',name='একই অনুসন্ধান আবার চেষ্টা করুন' if bn else 'Retry same inquiry')
    with p.expect_response(lambda r:urlparse(r.url).path=='/api/queries' and r.request.method=='POST') as again:
     retry.focus();p.keyboard.press('Enter')
    assert response.request.headers.get('idempotency-key')==again.value.request.headers.get('idempotency-key')
    response=again.value
   assert response.status==201,response.status;receipt=response.json()['data']['id']
   expect(dialog.get_by_text(receipt,exact=True)).to_be_visible()
   rec=ctx.request.get(base+'/api/queries?queryId='+receipt).json()['data']['queries'][0]
   assert (rec['supplierName'],rec['subject'],rec['message'],rec['productEvidence'],rec['product'])==(seller['name'],sub,msg,'store_only',None)
   # Independent, normally signed-in seller readback of its fixture inquiry.
   sc=pw.request.new_context(extra_http_headers={'Authorization':'Bearer '+seller['token']})
   sr=sc.get(base+'/api/supplier/queries/'+receipt);assert sr.ok;record=sr.json()['data']
   assert (record['supplierId'],record['buyerId'],record['subject'],record['message'],record['status'])==(seller['id'],buyer['id'],sub,msg,'open')
   sc.dispose();ctx.close()
  assert not any_support
  guest=b.new_context(viewport={'width':width,'height':840});browsing(guest,bn);p=guest.new_page();p.goto(base+'/?page=supplier-products&supplierId='+sellers[0]['id'],wait_until='domcontentloaded',timeout=180000)
  btn=p.get_by_role('button',name=label,exact=True);btn.focus();p.keyboard.press('Enter');dlg=p.get_by_role('dialog')
  expect(dlg).to_contain_text('ব্যক্তিগত অনুসন্ধান পাঠাতে ক্রেতা হিসেবে সাইন ইন করুন।' if bn else 'Sign in as a buyer to send a private inquiry.')
  assert dlg.locator('#private-ask-message').count()==0
  guest.close();print('PASS supplier catalog and preview keyboard → intended seller receipt; guest gated; no support call',width,'BN' if bn else 'EN',flush=True)
 b.close()
