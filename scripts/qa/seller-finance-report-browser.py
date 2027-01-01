"""Exercise real signed-in report routing and browser download on the 139 disposable seed."""
import csv, io, json, os, re, sqlite3, tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

base = os.environ['QA_BASE']
db = Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if not (re.fullmatch(r'http://127\.0\.0\.1:\d+', base)
        and re.fullmatch(r'/tmp/zylod-earnings-evidence-[\w-]+/fixture.sqlite', str(db))
        and os.getenv('ZYLOD_QA_DISPOSABLE_DB') == '1' and (db.parent/'finance-139.json').is_file()):
    raise ValueError('Use the disposable seller-finance-report fixture on loopback only')
tok = json.loads((db.parent/'actors.json').read_text())['seller']
ro = sqlite3.connect('file:'+str(db)+'?mode=ro', uri=True)
tables = ['orders', 'payments', 'walletTransactions', 'refunds', 'refundFundingAllocations', 'sellerPayouts', 'outboundTransferRecords']
def snapshot():
    return [list(ro.execute('select * from '+name+' order by id')) for name in tables]
before = snapshot()
expect.set_options(timeout=35000)
with sync_playwright() as pw, tempfile.TemporaryDirectory(prefix='zylod-qa-139-download-') as folder:
    browser = pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
    for width in (320, 360, 768, 1440):
        bn = width in (320, 768); lang = 'bn' if bn else 'en'
        c = browser.new_context(viewport={'width': width, 'height': 830}, accept_downloads=True)
        c.route('**/*', lambda r: r.continue_() if urlsplit(r.request.url).netloc == urlsplit(base).netloc and urlsplit(r.request.url).path != '/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
        c.add_cookies([{'name':'auth-token','value':tok,'url':base}])
        c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':'seller','userType':'supplier'},'token':tok}}))+');')
        c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':lang}))+');')
        assert c.request.patch(base+'/api/profile/language', data={'language':lang}).ok
        p = c.new_page(); calls = []
        p.on('request', lambda r: calls.append((r.method, urlsplit(r.url).path)))
        p.goto(base+'/?page=revenue-reports', wait_until='domcontentloaded')
        root = p.locator('[data-finance-pane=overview]'); expect(root).to_have_attribute('lang', lang)
        root.locator('[data-finance-period]').select_option('custom')
        root.locator('[data-finance-from]').fill('2026-12-10')
        root.locator('[data-finance-to]').fill('2026-12-10')
        root.locator('[data-apply-finance]').click()
        expect(root.locator('[data-finance-mode=custom]')).to_be_visible()
        for key, en, bengali in [('booked','22.25','২২.২৫'),('posted','7.25','৭.২৫'),('payout','2.05','২.০৫'),('payout-fee','0.15','০.১৫'),('refund','1.75','১.৭৫')]:
            expect(root.locator('[data-finance-measure="'+key+'"]')).to_contain_text(bengali if bn else en)
        expect(root.locator('[data-finance-measure=refund]')).to_contain_text('অসম্পূর্ণ' if bn else 'Incomplete')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        root.locator('[data-finance-target=detail]').click()
        detail=p.locator('[data-finance-pane=detail]')
        expect(detail.locator('[data-finance-mode=custom]')).to_contain_text('2026-12-10')
        expect(detail.locator('[data-finance-measure=held-refund]')).to_contain_text('১.৭৫' if bn else '1.75')
        expect(detail.locator('[data-finance-measure=external-refund]')).to_contain_text('৳০' if bn else '৳0')
        expect(detail.locator('[data-finance-unknown]')).to_contain_text('নিট মুনাফা' if bn else 'Net profit')
        detail.locator('[data-finance-target=export]').click()
        export=p.locator('[data-finance-pane=export]')
        expect(export.locator('[data-finance-mode=custom]')).to_be_visible()
        with p.expect_download() as ev:
            export.locator('[data-real-finance-download]').click()
        dl=ev.value
        assert dl.suggested_filename=='zylod-seller-report-2026-12-10_to_2026-12-10.csv'
        path=Path(folder)/(str(width)+'.csv');dl.save_as(str(path));raw=path.read_bytes()
        assert raw.startswith(b'\xef\xbb\xbf') and b'\r\n' in raw
        rows={r['source']:r for r in csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))}
        for r in rows.values():
            assert (r['period'],r['dhaka_from'],r['dhaka_through'],r['currency'])==('custom','2026-12-10','2026-12-10','BDT')
        assert rows['booked_goods_and_recorded_freight']['reconciled_total']=='22.25'
        assert rows['posted_seller_wallet_releases']['known_amount']=='7.25'
        assert rows['posted_seller_wallet_releases']['reconciled_total']==''
        assert rows['recorded_payout_filing_fees']['known_amount']=='0.15'
        assert [rows['supplier_refund_funding'][k] for k in ['known_amount','reconciled_total','record_count','unknown_count']]==['1.75','','2','1']
        assert rows['net_profit']['availability']=='not_reconciled' and rows['recognized_tax']['known_amount']==''
        assert b'5.75' not in raw and b'Private-transfer' not in raw and b'PRIVATE BUYER' not in raw
        assert [m for m,k in calls if k.endswith('/finance/report/export')]==['GET']
        assert not any(m not in ('GET','HEAD','OPTIONS') and k.startswith(('/api/finance','/api/orders','/api/supplier/','/api/wallet')) for m,k in calls)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2') and snapshot()==before
        c.close()
        print('PASS',width,lang,'exact Dhaka period preserved across three pages; actual authenticated CSV download matched sources and unknowns, with no private data, transfer, or ledger change',flush=True)
    browser.close()
