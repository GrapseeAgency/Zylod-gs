"""Signed-out verified-supplier discovery: real Next, disposable SQLite and Chromium."""
import json, os, re, sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

base = os.environ.get('QA_BASE', 'http://127.0.0.1:3548')
db_path = os.environ.get('DATABASE_URL', '').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB') != '1' or
    not re.fullmatch(r'/tmp/zylod-verified-directory-[a-zA-Z0-9-]+\.sqlite', db_path) or
    str(Path(db_path).resolve()) != db_path or not re.fullmatch(r'http://127\.0\.0\.1:\d+', base)):
    raise RuntimeError('Dedicated loopback verified-directory fixture required')
route = base + '/api/suppliers/directory'
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'), args=['--no-sandbox','--disable-dev-shm-usage'])
    for width, alias in [(320,'suppliers'),(360,'supplier-directory'),(768,'top-suppliers'),(1440,'verified-suppliers')]:
        bn=width in (360,1440)
        c=b.new_context(viewport={'width':width,'height':840})
        c.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+')')
        c.route('**/*',lambda r: r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
        if width==320:
            def fetch(**params):
                res=c.request.get(route,params=params);assert res.ok, res.status;return res.json()['data']
            orig=fetch();assert orig['total']==53 and len(orig['items'])==20 and orig['items'][-1]['id']=='d-sup-020'
            assert orig['items'][0]['rating'] is None and orig['items'][0]['reviewCount']==0
            # Let the cursor's last active supplier leave the public directory between reads.
            db=sqlite3.connect(db_path)
            try:
                db.execute("UPDATE users SET accountStatus='suspended' WHERE id='d-user-020'");db.commit()
                second=fetch(after=orig['nextCursor']);third=fetch(after=second['nextCursor'])
                all_ids=[x['id'] for pg in (orig,second,third) for x in pg['items']]
                assert second['total']==52 and second['items'][0]['id']=='d-sup-021' and len(set(all_ids))==53 and third['nextCursor'] is None
            finally:
                db.execute("UPDATE users SET accountStatus='active' WHERE id='d-user-020'");db.commit();db.close()
            assert c.request.get(route,params={'q':'Narsingdi','after':orig['nextCursor']}).status==400
            assert fetch(q='Jute cooperative')['total']==41
            for q in ['নরসিংদী','Narsingdi','Zaman']:
                late=fetch(q=q);assert late['total']==1 and late['items'][0]['id']=='d-sup-053'
                assert (late['items'][0]['productCount'],late['items'][0]['rating'],late['items'][0]['reviewCount'])==(1,3.5,2)
            assert fetch(q='Textile group 054')['total']==fetch(q='Textile group 055')['total']==0
        p=c.new_page();p.set_default_timeout(60000)
        p.goto(base+'/?page='+alias,wait_until='domcontentloaded',timeout=180000)
        search=p.locator('#verified-supplier-search')
        cards=p.locator('section a[href*="seller-storefront"]')
        nextbtn=p.get_by_role('button',name='পরের সরবরাহকারীরা' if bn else 'Next suppliers',exact=True)
        prev=p.get_by_role('button',name='আগের সরবরাহকারীরা' if bn else 'Previous suppliers',exact=True)
        def press(button):
            expect(button).to_be_enabled(timeout=90000);button.focus();p.keyboard.press('Enter')
        expect(cards).to_have_count(20,timeout=120000);expect(cards.first).to_contain_text('এখনও কোনো পর্যালোচনা নেই' if bn else 'No recorded reviews')
        press(nextbtn);expect(cards.first).to_have_attribute('href',re.compile('d-sup-021$'));press(prev)
        expect(cards.first).to_have_attribute('href',re.compile('d-sup-001$'))
        # A read failure does not claim empty results, reset the page, or keep page one's rows.
        intercept='**/api/suppliers/directory?*';once=[True]
        def interrupt(r):
            if 'after=' in r.request.url and once[0]:
                once[0]=False;r.fulfill(status=503,content_type='application/json',body='{"error":"test read interruption"}')
            else:r.continue_()
        p.route(intercept,interrupt);press(nextbtn);expect(p.get_by_role('alert')).to_be_visible();assert cards.count()==0
        press(p.get_by_role('alert').get_by_role('button'));expect(cards.first).to_have_attribute('href',re.compile('d-sup-021$'))
        p.unroute(intercept,interrupt);press(nextbtn);expect(cards).to_have_count(13);expect(cards.last).to_contain_text('Zaman Jute Mill')
        search.fill('NoSuchCoop');expect(cards).to_have_count(0);expect(p.get_by_text('এই অনুসন্ধানে কোনো অনুমোদিত সরবরাহকারী পাওয়া যায়নি।' if bn else 'No approved suppliers match this search.',exact=True)).to_be_visible()
        search.fill('Zaman');expect(cards).to_have_count(1);search.fill('');expect(cards).to_have_count(20)
        search.fill('নরসিংদী' if bn else 'Narsingdi');expect(cards).to_have_count(1)
        expect(cards.first).to_contain_text('৩.৫ / ৫' if bn else '3.5 / 5')
        expect(cards.first).to_contain_text('প্রকাশিত পণ্য: ১' if bn else 'Published listings: 1')
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+2')
        press(cards.first);expect(p.get_by_role('heading',name='Zaman Jute Mill',exact=True).first).to_be_visible(timeout=120000)
        print('PASS',width,'BN' if bn else 'EN',alias,'paging by keyboard, interrupted/retried next, clearing and regional search, exact storefront')
        c.close()
    b.close()
