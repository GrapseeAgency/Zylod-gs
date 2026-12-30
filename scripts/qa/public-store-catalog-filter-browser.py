"""Real signed-out supplier-catalog discovery, focused option evidence and storefront facets."""
import json,os,re
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');file=os.environ.get('DATABASE_URL','').removeprefix('file:')
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-store-catalog-filter-[a-zA-Z0-9-]+\.sqlite',file) or str(Path(file).resolve())!=file or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Requires dedicated local supplier-catalog fixture')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for ix,w in enumerate([320,360,768,1440]):
        bn=w in (360,1440);c=b.new_context(viewport={'width':w,'height':840})
        c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+')')
        c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
        def facts(**q):
            res=c.request.get(base+'/api/suppliers/factory/catalog-categories',params=q);assert res.ok;return res.json()['data']
        if ix==0:
            a=facts();bb=facts(after=a['nextCursor']);assert a['total']==30 and len(a['items'])==20 and len(bb['items'])==10 and not bb['nextCursor']
            both=facts(q='Loops');assert [(x['path'],x['count']) for x in both['items']]==[('Cloth › Loops',47),('Machinery › Loops',1)]
            assert facts(q='Tools 025')['items'][0]['count']==1
            wrong=c.request.get(base+'/api/suppliers/factory/catalog-categories',params={'after':a['nextCursor'],'q':'Tools'});assert wrong.status==400
        p=c.new_page();p.set_default_timeout(70000);p.goto(base+'/?page='+('supplier-products' if ix%2==0 else 'supplier-listing')+'&supplierId=factory',wait_until='domcontentloaded',timeout=180000)
        choose=p.get_by_role('button',name='সরবরাহকারীর বিভাগ বাছুন' if bn else 'Filter by supplier category',exact=True)
        search=p.locator('#store-product-search');cards=p.locator('section a[href*="product-detail"]')
        def press(widget):expect(widget).to_be_enabled();widget.focus();p.keyboard.press('Enter')
        def label(en,bengali):return bengali if bn else en
        expect(cards.first).to_contain_text('Stock listing 001',timeout=120000)
        press(choose);facet=p.locator('#store-category-search')
        nxt=p.get_by_role('button',name=label('Next categories','পরের বিভাগ'),exact=True);press(nxt)
        late=p.get_by_role('button',name=re.compile('^Tools 025 '));expect(late).to_be_enabled()
        press(late);expect(cards).to_have_count(1);expect(cards.first).to_contain_text('Stock listing 074')
        press(choose);facet.fill('Loops');machine=p.get_by_role('button',name=re.compile('^Machinery › Loops '));cloth=p.get_by_role('button',name=re.compile('^Cloth › Loops '))
        expect(cloth).to_contain_text('৪৭' if bn else '47');expect(machine).to_be_enabled()
        press(machine);expect(cards).to_have_count(1);expect(cards.first).to_contain_text('Industrial loop 12-pack')
        # Parent subtree has the same one eligible product: not unpublished or other sellers' rows.
        press(choose);facet.fill('Machinery');parent=p.get_by_role('button',name=re.compile(r'^Machinery \(machinery\)'));press(parent)
        expect(cards.first).to_contain_text('Industrial loop 12-pack')
        # A read interruption after a new submitted SKU does not show the previous unfiltered card as a match.
        pattern='**/api/products?*';interrupted=[False]
        def stop_once(r):
            if parse_qs(urlparse(r.request.url).query).get('search')==['লুপ-১২'] and not interrupted[0]:
                interrupted[0]=True;r.fulfill(status=503,content_type='application/json',body='{"error":"fixture read interrupted"}')
            else:r.continue_()
        p.route(pattern,stop_once);search.fill('লুপ-১২');search.press('Enter');alert=p.locator('section [role="alert"]').filter(has=p.get_by_role('button'));expect(alert).to_be_visible();assert cards.count()==0
        press(alert.get_by_role('button'));expect(cards).to_have_count(1);p.unroute(pattern,stop_once)
        hit=cards.first;expect(hit).to_contain_text('লুপ-১২ · Finish: Red');expect(hit).to_contain_text('৳৭৪.৫৫' if bn else '৳74.55');expect(hit).not_to_contain_text('৳১২.০০' if bn else '৳12.00')
        assert parse_qs(urlparse(hit.get_attribute('href')).query)['variantId']==['red-loop']
        search.fill('ROOT-001');search.press('Enter');expect(p.get_by_text(label('No published listings match these filters.','এই শর্তে কোনো প্রকাশিত পণ্য মেলেনি।'),exact=True)).to_be_visible()
        press(p.get_by_role('button',name=label('Clear category','বিভাগ সরান'),exact=True));expect(cards.first).to_contain_text('Stock listing 001')
        search.fill('');expect(cards).to_have_count(12)
        search.fill('DUP-PACK');search.press('Enter');expect(cards).to_have_count(1)
        expect(hit).to_contain_text('২ টি মিল' if bn else '2 matching options')
        expect(hit).to_contain_text('৳৩.০০' if bn else '৳3.00');expect(hit).to_contain_text('৳৮.০০' if bn else '৳8.00')
        assert 'variantId' not in parse_qs(urlparse(hit.get_attribute('href')).query)
        search.fill('লুপ-১২');search.press('Enter');expect(cards).to_have_count(1);expect(hit).to_contain_text('Industrial loop 12-pack')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        press(hit);expect(p.get_by_role('heading',name='Industrial loop 12-pack',exact=True).first).to_be_visible(timeout=120000)
        expect(p.get_by_role('button',name=re.compile('Finish: Red'))).to_have_attribute('aria-pressed','true',timeout=60000)
        print('PASS',w,'BN' if bn else 'EN','late category, identical leaf paths, full subtree count, option SKU, exact 12-piece price and PDP',flush=True)
        c.close()
    b.close()
