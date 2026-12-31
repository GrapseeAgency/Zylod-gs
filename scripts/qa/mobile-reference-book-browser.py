"""Exercise saved mobile references; no provider calls, withdrawals or payments."""
import json, os, re, sqlite3, sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright

base=os.environ['QA_BASE']
dbpath=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
path=Path(sys.argv[1]).resolve()
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)
    or not re.fullmatch(r'/tmp/zylod-storefront-terms-[\w-]+\.sqlite',str(dbpath))
    or path.parent.parent!=Path('/tmp') or not path.parent.name.startswith('zylod-storefront-browser-')):
    raise ValueError('Disposable fixture required')
f=json.loads(path.read_text())
db=sqlite3.connect('file:'+str(dbpath)+'?mode=ro',uri=True)
def evidence():
    return [list(db.execute('select * from '+t)) for t in ['wallets','walletTransactions','payments','orders','sellerPayouts','buyerPayouts']]
before=evidence()
with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
  for width,bn,provider in [(320,True,'bKash'),(360,False,'Nagad'),(768,True,'Rocket'),(1440,False,'Upay')]:
    with b.new_context(viewport={'width':width,'height':840}) as c:
      c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
      u=f['buyer'];c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}])
      assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
      c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':u['token'],'user':{'id':u['id'],'userType':'buyer'}}}))+')')
      p=c.new_page();p.set_default_timeout(60000);api=base+'/api/payment-methods/mobile-banking';dest=base+'/?page=upi-payment-setup'
      p.goto(dest,wait_until='domcontentloaded')
      expect(p.get_by_text(re.compile('Nagad:'))).to_contain_text('কনফিগার করা নেই' if bn else 'Not configured')
      p.get_by_role('button',name='মোবাইল হিসাবের তথ্য যোগ করুন' if bn else 'Add mobile reference').click()
      form=p.locator('form').filter(has=p.get_by_role('heading',name='মোবাইল হিসাবের তথ্য সংরক্ষণ করুন' if bn else 'Save a mobile reference'))
      selects=form.get_by_role('combobox')
      assert all(s.input_value()=='' for s in selects.all()) and not form.get_by_role('checkbox').is_checked()
      selects.nth(0).select_option(provider)
      number='0130000'+str(width).zfill(4)
      form.get_by_role('textbox').fill(number.translate(str.maketrans('0123456789','০১২৩৪৫৬৭৮৯')) if bn else number)
      with p.expect_response(lambda r:r.url==api and r.request.method=='POST') as saved:
        form.get_by_role('button',name='তথ্য সংরক্ষণ করুন' if bn else 'Save reference',exact=True).click()
      j=saved.value.json();assert saved.value.status==201 and j['created']
      rec=j['data'];rid=rec['id'];assert rec['accountType'] is None and rec['accountNumber']=='•••• '+number[-4:] and number not in json.dumps(rec)
      assert rec['verified'] is False and rec['usableForCheckout'] is False and rec['settlementAuthorized'] is False
      row=p.get_by_role('listitem').filter(has_text=number[-4:]);expect(row).to_contain_text(provider)
      expect(row).to_contain_text('হিসাবের ধরন নথিভুক্ত নেই' if bn else 'Account type not recorded')
      assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
      replay=c.request.post(api,data={'provider':provider,'accountNumber':'+88'+number});assert replay.ok and not replay.json()['created'] and replay.json()['data']['id']==rid
      row.get_by_role('button',name='মুছুন' if bn else 'Remove',exact=True).click()
      row.get_by_role('button',name='মুছে ফেলা নিশ্চিত করুন' if bn else 'Confirm removal',exact=True).click()
      expect(row).to_have_count(0)
      print(f'PASS {width} {provider}: explicit filing, masked suffix, no provider authorization, canonical replay and confirmed removal')
  b.close()
assert evidence()==before
