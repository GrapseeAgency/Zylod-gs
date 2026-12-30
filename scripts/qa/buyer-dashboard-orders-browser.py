"""Read-only synthetic entrypoint rehearsal. The recorded order rows must be unchanged after navigation."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');path=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-dashboard-order-rows-[a-zA-Z0-9-]+\.sqlite',path)
    or str(Path(path).resolve())!=path or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):raise RuntimeError('Disposable dashboard database and loopback required')
buyers=json.loads(Path(path+'.fixture.json').read_text())['buyers']
def source():
    with sqlite3.connect('file:'+path+'?mode=ro',uri=True) as cx:
        return {s:cx.execute('SELECT * FROM '+s+' ORDER BY id').fetchall() for s in ('orders','subOrders','orderItems','productVariants','products','payments')}
def context(b,who,w,bn):
    c=b.new_context(viewport={'width':w,'height':840})
    c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
    c.add_cookies([{'url':base,'name':'auth-token','value':who['token']}])
    c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':who['token'],'user':{'id':who['id'],'userType':'buyer'}}}))+')')
    assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
    return c

before=source()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    other=context(b,buyers[1],1280,False);assert [o['id'] for o in other.request.get(base+'/api/buyer/dashboard').json()['data']['recentOrders']]==['newest-other'];other.close()
    for w in [320,360,768,1440]:
        bn=w in (360,1440);c=context(b,buyers[0],w,bn);p=c.new_page();p.set_default_timeout(60000)
        def word(en,be):return be if bn else en
        def digits(n):return str(n).translate(str.maketrans('0123456789','০১২৩৪৫৬৭৮৯')) if bn else str(n)
        r=c.request.get(base+'/api/buyer/dashboard');assert r.ok,r.status
        rows=r.json()['data']['recentOrders'];assert [x['id'] for x in rows]==['z-multi','y-single','x-legacy','empty-6','empty-5','empty-4','empty-3','empty-2']
        multi,single,old=rows[:3];assert [multi[k] for k in ('itemCount','supplierCount','shipmentCount','fulfillmentStatus','paymentStatus','singleLine')]==[6,2,3,'partial','partial',None],multi
        assert {s['status']:s['count'] for s in multi['shipmentStates']}=={'shipped':1,'cancelled':1,'delivered':1}
        assert single['singleLine']['variantSku']=='RED-ORIGINAL' and single['singleLine']['productName']=='Woven cotton north' and single['singleLine']['variantLabel']=='Weave: Red cotton'
        assert old['singleLine'] is None and old['summary']=='1 order line' and rows[3]['fulfillmentStatus'] is None
        p.goto(base+'/?page=buyer-dashboard',wait_until='domcontentloaded',timeout=180000)
        panel=p.get_by_role('list',name=word('Recent order records','সাম্প্রতিক অর্ডারের হিসাব'),exact=True)
        row=panel.locator(':scope > li');expect(row).to_have_count(8,timeout=120000)
        for en,be,n in [('Order lines:','অর্ডার লাইন:',6),('Suppliers:','সরবরাহকারী:',2),('Shipments:','চালান:',3),('Shipped:','পাঠানো হয়েছে:',1),('Cancelled:','বাতিল:',1),('Delivered:','পৌঁছে দেওয়া হয়েছে:',1)]:
            expect(row.nth(0)).to_contain_text(word(en,be)+' '+digits(n))
        expect(row.nth(0)).to_contain_text(word('Payment: Partially paid','পেমেন্ট: আংশিক পরিশোধিত'))
        expect(row.nth(1)).to_contain_text('Woven cotton north · Weave: Red cotton');expect(row.nth(1)).to_contain_text('RED-ORIGINAL')
        expect(row.nth(2)).to_contain_text(word('Original product label not recorded','অর্ডারকালীন পণ্যের নাম নথিভুক্ত নেই'))
        expect(row.nth(3)).to_contain_text(word('No shipment recorded','কোনো চালান নথিভুক্ত নেই'))
        assert not any(x in panel.inner_text() for x in ['Changed synthetic upholstery','REPLACED-SKU','Blue denim','TEST-newest-other'])
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        link=row.first.get_by_role('button');link.focus();p.keyboard.press('Enter');p.wait_for_url(re.compile(r'(?=.*page=order-detail)(?=.*orderId=z-multi)'))
        c.close();print(f'{w} '+('bn' if bn else 'en')+': 6 lines, 2 suppliers, 3 distinct shipment states, original option, unavailable legacy label, specific order handoff',flush=True)
    b.close()
assert before==source()
print('Historical purchase records and catalog unchanged.')
