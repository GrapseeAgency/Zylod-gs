"""Buyer files an exact single item and a same-supplier basket against a disposable loopback server."""
import json,os,re,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
fixture=Path(sys.argv[1]).resolve()
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-buyer-rfq-browser-'):
    raise RuntimeError('Dedicated local buyer fixture required')
base=os.environ.get('QA_BASE','http://127.0.0.1:3547')
if not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Loopback only')
f=json.loads(fixture.read_text())
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for w in [320,360,768,1440]:
        bn=w in (360,1440)
        if len(sys.argv)>2 and str(w) not in sys.argv[2:]:continue
        for flow in ['single','basket']:
            ctx=b.new_context(viewport={'width':w,'height':840})
            ctx.add_cookies([{'url':base,'name':'auth-token','value':f['token']}])
            ctx.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':f['token'],'user':{'id':f['uid'],'userType':'buyer'}}}))+')')
            ctx.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in urlparse(r.request.url).query else r.abort())
            assert ctx.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'},timeout=120000,max_retries=3).ok
            p=ctx.new_page();p.set_default_timeout(60000)
            p.goto(base+'/?page=quote-request'+('&mode=basket' if flow=='basket' else ''),wait_until='domcontentloaded',timeout=180000)
            if flow=='single':
                opener=p.get_by_role('button',name='ক্যাটালগ থেকে বাছুন' if bn else 'Choose from catalog')
                opener.wait_for(timeout=120000);opener.focus();p.keyboard.press('Enter')
            search=p.locator('#rfq-public-search' if flow=='single' else '#basket-search')
            nxt=p.get_by_role('button',name='পরের পণ্যগুলো' if bn else 'Next listings',exact=True)
            expect(nxt).to_be_enabled(timeout=120000);nxt.focus();p.keyboard.press('Enter')
            expect(p.get_by_text(re.compile('Catalog page 2|ক্যাটালগের পৃষ্ঠা ২'))).to_be_visible(timeout=30000)
            search.fill('দূর-নীল-103')
            if flow=='single':
                attach=p.get_by_role('button',name=re.compile(r'^(Attach|সংযুক্ত করুন): Weave 103'))
                expect(attach).to_be_enabled(timeout=30000);attach.focus();p.keyboard.press('Enter')
                variant=p.locator('#rfq-variant')
                expect(variant).to_have_value('',timeout=30000);variant.select_option(f['vid'])
                p.locator('#rfq-title').fill('Buyer single catalog '+str(w))
                p.locator('#rfq-description').fill('Record these exact 12-piece packs')
                p.locator('#rfq-quantity').fill('২.২৫' if bn else '2.25')
            else:
                sel=p.locator('#basket-product');expect(sel.locator('option[value="'+f['pid']+'"]')).to_have_count(1,timeout=30000)
                sel.select_option(f['pid']);variant=p.locator('#basket-variant');expect(variant).to_have_value('');variant.select_option(f['vid'])
                add=p.get_by_role('button',name='নির্দিষ্ট SKU যোগ করুন' if bn else 'Add exact SKU',exact=True)
                add.focus();p.keyboard.press('Enter')
                qty=p.locator('#basket-qty-0');qty.fill('২.২৫' if bn else '2.25')
                search.fill('NEIGHBOUR-CUT')
                expect(p.get_by_text(re.compile(r'(Matching listings on this page: 0|এই পৃষ্ঠায় মিলে যাওয়া পণ্য: ০)'))).to_be_visible(timeout=30000)
                expect(qty).to_have_value('২.২৫' if bn else '2.25')
                if w==360:
                    p.route('**/api/rfq/catalog?**',lambda route:route.abort(),times=1)
                search.fill('WEAVE-21')
                if w==360:
                    retry=p.get_by_role('button',name='আবার চেষ্টা করুন',exact=True)
                    expect(retry).to_be_enabled(timeout=30000);retry.focus();p.keyboard.press('Enter')
                expect(sel.locator('option[value="'+f['trim']+'"]')).to_have_count(1,timeout=30000)
                sel.select_option(f['trim']);add.focus();p.keyboard.press('Enter')
                p.locator('#basket-title').fill('Buyer basket catalog '+str(w));p.locator('#basket-description').fill('One exact option and a plain trim')
            assert p.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2'),(w,flow,'page overflow')
            submit=p.locator('form').filter(has=p.locator('#rfq-title' if flow=='single' else '#basket-title')).locator('button[type=submit]')
            expect(submit).to_be_enabled(timeout=30000)
            with p.expect_response(lambda r:r.url==base+'/api/rfq' and r.request.method=='POST',timeout=120000) as posted:
                submit.focus();p.keyboard.press('Enter')
            res=posted.value;j=res.json()
            assert res.status==201 and j['replayed']==False,(res.status,j.get('error'))
            rid=j['filingReceipt']['id']
            d=ctx.request.get(base+'/api/rfq/'+rid,timeout=120000,max_retries=3).json()['data']
            if flow=='single':
                assert d['requestedSku']['variantId']==f['vid'] and d['requestedSku']['bundleSize']==12 and d['quantity']==2.25,d
            else:
                assert len(d['items'])==2,d
                assert any(x['requestedSku']['variantId']==f['vid'] and x['requestedSku']['bundleSize']==12 and x['quantity']==2.25 for x in d['items']),d
                assert any(x['requestedSku']['productId']==f['trim'] and x['quantity']==1 for x in d['items']),d
            print('PASS buyer',flow,w,'BN' if bn else 'EN', 'real filing for exact variant beyond first page',flush=True)
            ctx.close()
    b.close()
