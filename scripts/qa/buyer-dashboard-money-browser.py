"""Read-only synthetic entrypoint rehearsal. The money tables must be unchanged after navigation."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');path=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-buyer-dashboard-money-[a-zA-Z0-9-]+\.sqlite',path)
    or str(Path(path).resolve())!=path or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):raise RuntimeError('Disposable dashboard database and loopback required')
buyers=json.loads(Path(path+'.fixture.json').read_text())['buyers']
def source():
    with sqlite3.connect('file:'+path+'?mode=ro',uri=True) as cx:
        return {s:cx.execute('SELECT * FROM '+s+' ORDER BY id').fetchall() for s in ('orders','subOrders','payments','refunds','outboundTransferRecords','userCoupons','coupons')}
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
    other=context(b,buyers[1],1280,False);r=other.request.get(base+'/api/buyer/dashboard');assert r.ok,(r.status,r.text()[:200])
    other_data=r.json()['data'];assert other_data['stats']['totalSpentBDT']==700 and other_data['money']['refundedBDT']==0 and other_data['stats']['totalOrders']==1;assert other_data['money']['periodReceivedBDT']==0.01;other.close()
    for w in [320,360,768,1440]:
        bn=w in (360,1440);c=context(b,buyers[0],w,bn);p=c.new_page();p.set_default_timeout(60000)
        r=c.request.get(base+'/api/buyer/dashboard');assert r.ok,r.text()[:200]
        d=r.json()['data'];m=d['money'];s=d['stats']
        assert (s['totalOrders'],s['activeOrders'],s['totalSpentBDT'],s['totalSavingsBDT'],d['couponSavings'])==(4,2,69.34,6.55,1),s
        assert [m[k] for k in ('bookedOrderValueBDT','receivedBDT','refundedBDT','pendingPaymentBDT','periodReceivedBDT','periodRefundedBDT','periodNetBDT','undatedReceipts','undatedReceivedBDT','couponCoveredOrders','couponUncoveredOrders','statusWithoutReceiptOrders')]==[1955.67,90.58,21.24,16.07,47.38,21.24,26.14,1,3.09,2,2,1],m
        assert [r['amount'] for r in d['spendingData']]==[25.25,12.11,0,-9.13,-12.11,10.02],d['spendingData']
        def word(en,bn_=None):return bn_ if bn else en
        p.goto(base+'/?page=buyer-dashboard',wait_until='domcontentloaded',timeout=180000)
        panel=p.get_by_role('region',name=word('Order money records','অর্ডারের আর্থিক হিসাব'),exact=True);expect(panel).to_be_visible(timeout=120000)
        def value(v):
            return p.evaluate("""([v,loc])=>new Intl.NumberFormat(loc,{style:'currency',currency:'BDT',currencyDisplay:'narrowSymbol',minimumFractionDigits:2,maximumFractionDigits:2}).format(v)""",[v,'bn-BD' if bn else 'en-BD'])
        if w==320:
            statements=[c.request.get(base+'/api/invoices/'+oid).json()['data'] for oid in ['past','unpaid','old-marker','cancel']]
            assert round(sum(v['verifiedReceived'] for v in statements),2)==m['receivedBDT'] and round(sum(v['verifiedRefunded'] for v in statements),2)==m['refundedBDT']
        for num in [90.58,21.24,1955.67,16.07,3.09,6.55]:expect(panel.get_by_text(value(num),exact=(num!=3.09)).first).to_be_visible()
        expect(p.get_by_text(value(69.34),exact=True).first).to_be_visible()
        table=p.get_by_role('table',name=word('Amounts in Bangladesh taka','বাংলাদেশি টাকায় হিসাব'));expect(table.locator('tbody tr')).to_have_count(6)
        expect(table.locator('tfoot td').nth(2)).to_have_text(value(26.14));expect(table.locator('tbody tr').nth(4).locator('td').nth(2)).to_have_text(value(-12.11))
        local=table.locator('..');local.focus();p.keyboard.press('End');assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        link=panel.get_by_role('button',name=word('Open my orders','আমার অর্ডার খুলুন'),exact=True)
        link.focus();p.keyboard.press('Enter');p.wait_for_url(re.compile(r'[?&]page=orders(?:&|$)'))
        c.close();print(str(w)+' '+('bn' if bn else 'en')+': dated table + signed refunds + scoped receipts + keyboard order handoff',flush=True)
    b.close()
assert before==source()
print('All source order, payment, refund, outbound evidence and coupon records unchanged.')
