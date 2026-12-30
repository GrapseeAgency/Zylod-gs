"""Real archive → product evidence (no certificate document fetched), disposable and signed out."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');file=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-store-cert-[a-zA-Z0-9-]+\.sqlite',file)
    or str(Path(file).resolve())!=file or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):
    raise RuntimeError('Dedicated certificate database and loopback required')
route=base+'/api/suppliers/s-loom/certificate-window'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for ix,w in enumerate([320,360,768,1440]):
        bn=w in (360,1440);c=b.new_context(viewport={'width':w,'height':840})
        c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+')')
        c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
        def select(**params):
            r=c.request.get(route,params=params);assert r.ok,str(r.status);return r.json()['data']
        if ix==0:
            header=c.request.get(base+'/api/supplier/storefront?supplierId=s-loom').json()['data']['certificationRollup']
            assert [header[k] for k in ['total','active','expiringSoon','expired','notYetIssued','noExpiryRecorded','inconsistentDates']]==[47,42,1,1,1,1,1];assert len(header['recent'])==6
            a=select();bb=select(after=a['nextCursor']);cc=select(after=bb['nextCursor'])
            ids=[e['id'] for pg in [a,bb,cc] for e in pg['items']];assert len(ids)==len(set(ids))==47 and cc['nextCursor'] is None
            for st,rid in [('not_yet_issued','future'),('expired','expired'),('expiring_soon','soon'),('inconsistent_dates','wrong'),('no_expiry_recorded','undated')]:
                window=select(status=st);assert window['total']==1 and window['items'][0]['id']==rid
                row=window['items'][0];evidence=c.request.get(base+'/api/products/'+row['productId']+'/certifications').json()['data']
                assert next(e['status'] for e in evidence if e['id']==rid)==st
            for key,expected in [('Future Batch Record',[]),('Expired Batch Record',[]),('Restored Dates Record',[]),('Approaching Record',['loom-product-4']),('No Expiry Record',['loom-product-4'])]:
                result=c.request.get(base+'/api/products',params={'certification':key}).json()['data'];assert [x['id'] for x in result]==expected
            assert c.request.get(route,params={'after':a['nextCursor'],'status':'expired'}).status==400
        p=c.new_page();p.set_default_timeout(70000);p.goto(base+'/?page=seller-storefront&supplierId=s-loom',wait_until='domcontentloaded',timeout=180000)
        expect(p.get_by_role('heading',name='Loom Factory',exact=True)).to_be_visible(timeout=120000)
        certificates=p.get_by_role('tab',name=re.compile('^সনদ' if bn else '^Certifications'))
        def press(el):expect(el).to_be_enabled();el.focus();p.keyboard.press('Enter')
        press(certificates);panel=p.get_by_role('tabpanel');rows=panel.get_by_role('listitem')
        expect(rows).to_have_count(20,timeout=120000);expect(rows.first).to_contain_text('ইস্যুর তারিখ ভবিষ্যতে' if bn else 'Future issue date')
        older=panel.get_by_role('button',name='পুরোনো সনদ' if bn else 'Older filings',exact=True)
        newer=panel.get_by_role('button',name='নতুন সনদ' if bn else 'Newer filings',exact=True)
        failed=[False]
        def stop(r):
            if 'after=' in r.request.url and not failed[0]:failed[0]=True;r.fulfill(status=503,content_type='application/json',body='{"error":"fixture read interrupt"}')
            else:r.continue_()
        p.route('**/certificate-window?*',stop);press(older)
        warning=panel.get_by_role('alert');expect(warning).to_be_visible();assert rows.count()==0;press(warning.get_by_role('button'))
        expect(rows).to_have_count(20);p.unroute('**/certificate-window?*',stop)
        press(older);expect(rows).to_have_count(7);expect(rows.last).to_contain_text('Expired Batch Record')
        press(newer);expect(rows).to_have_count(20)
        search=panel.locator('#store-filing-search');filterbox=panel.locator('#store-filing-state')
        search.fill('Dhaka Textile Lab');expect(rows).to_have_count(5)
        for value,label in [('inconsistent_dates','দাখিল করা তারিখে অসংগতি' if bn else 'Conflicting filed dates'),('no_expiry_recorded','মেয়াদ লেখা নেই' if bn else 'No expiry recorded'),('not_yet_issued','ইস্যুর তারিখ ভবিষ্যতে' if bn else 'Future issue date')]:
            filterbox.select_option(value);expect(rows).to_have_count(1);expect(rows.first).to_contain_text(label)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        dest=rows.first.get_by_role('link');assert 'productId=loom-product-5' in dest.get_attribute('href') and 'tab=certifications' in dest.get_attribute('href')
        press(dest);expect(p.get_by_role('heading',name='Woven roll 5',exact=True).first).to_be_visible(timeout=120000)
        # The exact product's certificate panel opens by link, without a manual tab click.
        filing=p.get_by_role('heading',name='Future Batch Record',exact=True);expect(filing).to_be_visible()
        expect(p.get_by_text('ইস্যুর তারিখ ভবিষ্যতে' if bn else 'Future issue date',exact=True)).to_be_visible()
        assert p.get_by_text('Valid',exact=True).count()==0
        print('PASS',w,'BN' if bn else 'EN','47 filed records, status+issuer filters, interrupted page, exact product and future issue date',flush=True)
        c.close()
    b.close()
db=sqlite3.connect(file);assert db.execute('SELECT count(*) FROM productCertifications').fetchone()[0]==49 and db.execute('SELECT count(*) FROM orders').fetchone()[0]==0;db.close()
