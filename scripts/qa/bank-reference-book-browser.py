"""Test only recorded bank settings against a disposable local app, never a payment or payout."""
import json
import os
import re
import sqlite3
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

base = os.environ['QA_BASE']
database = Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
fixture = Path(sys.argv[1]).resolve()
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB') != '1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+', base)
        or not re.fullmatch(r'/tmp/zylod-storefront-terms-[\w-]+\.sqlite', str(database))
        or fixture.parent.parent != Path('/tmp') or not fixture.parent.name.startswith('zylod-storefront-browser-')):
    raise ValueError('Use a dedicated disposable storefront fixture and loopback server')
f = json.loads(fixture.read_text())
db = sqlite3.connect('file:' + str(database) + '?mode=ro', uri=True)
def money_records():
    return {t: list(db.execute('select * from ' + t)) for t in
            ('orders', 'payments', 'wallets', 'walletTransactions', 'sellerPayouts', 'buyerPayouts')}
before = money_records()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
    for w, role, bn in [(320,'supplier',False),(360,'buyer',True),(768,'buyer',False),(1440,'supplier',True)]:
        user=f['buyer'] if role=='buyer' else f['sellers'][0]
        with browser.new_context(viewport={'width':w,'height':840}) as c:
            c.route('**/*', lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
            c.add_cookies([{'url':base,'name':'auth-token','value':user['token']}])
            uid=c.request.get(base+'/api/profile/me').json()['data']['id']
            assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
            c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':user['token'],'user':{'id':uid,'userType':role}}}))+')')
            p=c.new_page();p.set_default_timeout(60000)
            dest='seller-payout-methods' if role=='supplier' else 'bank-accounts';api=base+'/api/bank-accounts'
            p.goto(base+'/?page='+dest,wait_until='domcontentloaded')
            p.get_by_role('button',name='ব্যাংক হিসাবের তথ্য যোগ করুন' if bn else 'Add bank reference',exact=True).click()
            form=p.locator('form').filter(has=p.get_by_role('heading',name='ব্যাংক হিসাবের তথ্য সংরক্ষণ করুন' if bn else 'Save a bank reference'))
            boxes=form.get_by_role('textbox');expect(boxes).to_have_count(5)
            assert all(i.input_value()=='' for i in boxes.all()) and not form.get_by_role('checkbox').is_checked()
            bank='তাঁত সমবায় '+str(w);number='0000000000'+str(w).zfill(4);holder='Fixture buyer'
            for i,value in enumerate((bank,number,holder)):boxes.nth(i).fill(value)
            with p.expect_response(lambda r:r.url==api+'/file' and r.request.method=='POST') as reply:
                form.get_by_role('button',name='তথ্য সংরক্ষণ করুন' if bn else 'Save reference',exact=True).click()
            j=reply.value.json();assert reply.value.status==201 and j['created']
            rid=j['data']['id'];assert 'accountHolderName' not in j['data'] and 'routingNumber' not in j['data']
            data=next(x for x in c.request.get(api).json()['data'] if x['id']==rid);assert data['accountNumber']=='•••• '+number[-4:] and number not in json.dumps(j)
            assert data['branchName'] is None and data['routingNumber'] is None and data['verified'] is False and data['verification']=='not_recorded' and data['settlementAuthorized'] is False and data['usableForCheckout'] is False
            expect(p).to_have_url(re.compile('page='+dest));row=p.get_by_role('listitem').filter(has_text=bank)
            expect(row).to_contain_text(number[-4:]);expect(row).to_contain_text('নথিভুক্ত নেই' if bn else 'Not recorded')
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
            row.get_by_role('button',name='পছন্দের তথ্য হিসেবে রাখুন' if bn else 'Prefer this reference').click()
            expect(row).to_contain_text('পছন্দের সংরক্ষিত তথ্য' if bn else 'Preferred saved reference')
            replay=c.request.post(api,data={'bankName':bank,'accountNumber':number,'accountHolderName':holder})
            assert replay.ok and replay.json()['created'] is False and replay.json()['data']['id']==rid and replay.json()['data']['isDefault']
            merged=c.request.get(base+'/api/payment-methods').json()['data'];generic=next(x for x in merged if x['id']==rid)
            assert generic['accountNumber']==data['accountNumber'] and generic['usableForCheckout'] is False
            row.get_by_role('button',name='মুছুন' if bn else 'Remove',exact=True).click()
            row.get_by_role('button',name='বাতিল' if bn else 'Cancel',exact=True).click();expect(row).to_be_visible()
            row.get_by_role('button',name='মুছুন' if bn else 'Remove',exact=True).click()
            row.get_by_role('button',name='মুছে ফেলা নিশ্চিত করুন' if bn else 'Confirm removal',exact=True).click()
            expect(row).to_have_count(0)
            assert all(x['id']!=rid for x in c.request.get(api).json()['data'])
            print(f'PASS {w} {role}: blank form, actual masked reference, no invented fields, preference, lost-response replay, confirmed removal')
    browser.close()
assert money_records()==before
