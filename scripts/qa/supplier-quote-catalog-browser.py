"""Run against a dedicated loopback web server with supplier-quote-catalog-smoke.mjs's synthetic fixture."""
import json, os, re, sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

fixture=Path(sys.argv[1]).resolve()
if fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-seller-lookup-browser-') or os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1':
    raise RuntimeError('Private disposable catalog fixture required')
base=os.environ.get('QA_BASE','http://127.0.0.1:3546')
if urlparse(base).hostname!='127.0.0.1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):
    raise RuntimeError('Loopback server required')
f=json.loads(fixture.read_text())
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for req in f['requests']:
        w=req['width']; bn=w in (360,1440)
        if len(sys.argv)>2 and str(w) not in sys.argv[2:]:continue
        ctx=b.new_context(viewport={'width':w,'height':840})
        ctx.add_cookies([{'url':base,'name':'auth-token','value':f['token']}])
        ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':f['token'],'user':{'id':f['userId'],'userType':'supplier','companyName':'Synthetic fabrics'}}}))+')')
        ctx.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in urlparse(r.request.url).query else r.abort())
        p=ctx.new_page();p.set_default_timeout(55000)
        # The stored language and live session are source data, not mocked HTTP.
        loc=ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'},timeout=120000)
        assert loc.ok,loc.status
        legacy=os.environ.get('ZYLOD_LEGACY_BULK_ENTRY')=='1'
        for flow in ['single','basket']:
            target=('seller-bulk-order-inquiry&'+('id' if w in (320,768) else 'rfqId') if legacy else 'customer-rfq-inbox&rfqId')+'='+req[flow]
            p.goto(base+'/?page='+target,wait_until='domcontentloaded',timeout=180000)
            opener=p.get_by_role('button',name=re.compile('Respond with a quote|দরপত্র দিয়ে উত্তর দিন'))
            try: opener.first.wait_for(timeout=120000)
            except Exception:
                print('Open failure:',p.locator('body').inner_text()[:2200],flush=True);raise
            opener.first.focus();p.keyboard.press('Enter')
            dlg=p.get_by_role('dialog')
            search=dlg.locator('#offer-catalog-search' if flow=='single' else '#basket-owned-search')
            select=dlg.locator('#quote-offer-product' if flow=='single' else '#basket-offer-product-0')
            variant=dlg.locator('#quote-offer-variant' if flow=='single' else '#basket-offer-variant-0')
            px=dlg.locator('#quote-price' if flow=='single' else '#basket-unit-price-0')
            expect(dlg.get_by_text(re.compile('Matching listings on this page|এই পৃষ্ঠায় মিলে যাওয়া পণ্য'))).to_be_visible(timeout=120000)
            assert select.locator('option[value="'+f['pid']+'"]').count()==0
            nxt=dlg.get_by_role('button',name='পরের পণ্যগুলো' if bn else 'Next listings')
            nxt.focus();p.keyboard.press('Enter')
            expect(dlg.get_by_text(re.compile('Catalog page 2|ক্যাটালগের পৃষ্ঠা ২'))).to_be_visible(timeout=20000)
            search.fill('LATE-রোল')
            expect(select.locator('option[value="'+f['pid']+'"]')).to_have_count(1)
            select.select_option(f['pid']);expect(variant).to_be_enabled()
            variant.select_option(f['vid'])
            px.fill('১২.৫০' if bn else '12.50')
            if flow=='basket' and w==360:
                p.route('**/api/supplier/rfqs/offer-catalog?**',lambda route:route.abort(),times=1)
                search.fill('Fabric 20')
                retry=dlg.get_by_role('button',name='আবার চেষ্টা করুন',exact=True)
                expect(retry).to_be_visible()
                expect(px).to_have_value('১২.৫০')
                retry.focus();p.keyboard.press('Enter')
            else:
                search.fill('Fabric 20')
            expect(dlg.get_by_text(re.compile('Matching listings on this page|এই পৃষ্ঠায় মিলে যাওয়া পণ্য'))).to_be_visible()
            expect(px).to_have_value('১২.৫০' if bn else '12.50');expect(select).to_have_value(f['pid'])
            expect(variant).to_have_value(f['vid'])
            if flow=='basket':
                other=dlg.locator('#basket-offer-product-1');expect(other).to_be_enabled()
                other.select_option(f['trim']);dlg.locator('#basket-unit-price-1').fill('৩' if bn else '3')
            assert dlg.evaluate('(e)=>e.scrollWidth<=e.clientWidth+2'),(w,flow,'modal overflow')
            send=dlg.get_by_role('button',name=re.compile('^Send quote$|^দরপত্র পাঠান$'))
            expect(send).to_be_enabled()
            with p.expect_response(lambda r:r.url.endswith('/'+req[flow]+'/quote') and r.request.method=='POST',timeout=120000) as quoted:
                send.focus();p.keyboard.press('Enter')
            resp=quoted.value;j=resp.json()
            assert resp.status==201,(resp.status,j)
            # Re-read the real saved quote. Single and whole basket preserve the
            # exact supplier option, price and ordered quantity when filed.
            d=ctx.request.get(base+'/api/supplier/rfqs/'+req[flow],max_retries=3).json()['data']['myQuote']
            if flow=='single':
                assert d['offer']['productId']==f['pid'] and d['offer']['variantId']==f['vid'] and d['offer']['totalPrice']==25,d
            else:
                assert d['totalPrice']==31 and len(d['lines'])==2 and any(l['variantId']==f['vid'] and l['pricePerUnit']==12.5 for l in d['lines']),d
            print('PASS actual RFQ',('legacy bulk alias' if legacy else 'canonical'),flow,w,'BN' if bn else 'EN','keyboard pagination, exact SKU, retained terms and recorded quote',flush=True)
        ctx.close()
    b.close()
