"""Signed buyer follows a supplier, reaches the same relation on dashboard and in archive."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');path=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-follow-suppliers-[a-zA-Z0-9-]+\.sqlite',path)
    or str(Path(path).resolve())!=path or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):
    raise RuntimeError('Dedicated public-supplier follow fixture and loopback required')
buyers=json.loads(Path(path+'.fixture.json').read_text())['buyers'];service=base+'/api/buyer/favorite-suppliers/window';target=base+'/api/suppliers/store-055/favorite'
def setup(b,who,w,bn):
    c=b.new_context(viewport={'width':w,'height':840})
    c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
    c.add_cookies([{'url':base,'name':'auth-token','value':who['token']}])
    c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':who['token'],'user':{'id':who['id'],'userType':'buyer'}}}))+')')
    assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
    return c
def window(c,**params):
    r=c.request.get(service,params=params);assert r.ok,str(r.status)+r.text()[:220];return r.json()['data']
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    other=setup(b,buyers[1],1280,False);assert [r['id'] for r in window(other)['items']]==['store-056'];other.close()
    for ix,w in enumerate([320,360,768,1440]):
        bn=w in (360,1440);c=setup(b,buyers[0],w,bn)
        def label(en,bengali):return bengali if bn else en
        if ix==0:
            a=window(c);bb=window(c,after=a['nextCursor']);cc=window(c,after=bb['nextCursor'])
            ids=[x['id'] for pg in (a,bb,cc) for x in pg['items']];assert len(set(ids))==len(ids)==53 and 'store-054' not in ids
            assert window(c,sort='rating')['items'][0]['id']=='store-051'
            lead=window(c,sort='listings')['items'][0];assert [lead[k] for k in ['id','published','orderCount','verified','rating']]==['store-052',3,1,False,3]
            off=a['items'][0];assert off['id']=='store-053' and not off['available'] and off['published'] is None
            dashboard=c.request.get(base+'/api/buyer/dashboard').json()['data']['favoriteSuppliers']
            assert [r['id'] for r in dashboard]==ids[:5] and dashboard[1]['orderCount']==1
        p=c.new_page();p.set_default_timeout(60000)
        def press(el):expect(el).to_be_enabled(timeout=90000);el.focus();p.keyboard.press('Enter')
        p.goto(base+'/?page=seller-storefront&supplierId=store-055',wait_until='domcontentloaded',timeout=180000)
        save=p.get_by_role('button',name=label('Save supplier','সরবরাহকারী সংরক্ষণ করুন'),exact=True)
        writes=[]
        if ix==1:
            def lost(r):
                if r.request.method=='POST':
                    res=r.fetch();assert res.ok;writes.append(res.json()['data']['id']);r.abort()
                else:r.continue_()
            p.route(target,lost)
        press(save);expect(p.get_by_role('button',name=label('Unfollow supplier','সরবরাহকারীকে অনুসরণ বন্ধ করুন'),exact=True)).to_be_visible()
        if ix==1:assert len(writes)==1;p.unroute(target,lost)
        after_save=c.request.get(target).json()['data'];assert after_save['following'] and after_save['relationshipId']
        p.goto(base+'/?page=buyer-dashboard',wait_until='domcontentloaded',timeout=180000)
        saved_panel=p.get_by_text(label('Favorite Suppliers','পছন্দের সরবরাহকারী'),exact=True).first.locator('../..').locator('..')
        expect(saved_panel.get_by_text('Mill 055',exact=True)).to_be_visible(timeout=120000)
        allbtn=saved_panel.get_by_role('button',name=re.compile('View All|সব দেখুন|সকল',re.I)).first;press(allbtn)
        search=p.locator('#saved-supplier-search');sort=p.locator('#saved-supplier-sort');rows=p.locator('main li').filter(has=p.get_by_role('heading',level=2))
        expect(search).to_be_visible(timeout=120000);expect(rows).to_have_count(20)
        nxt=p.get_by_role('button',name=label('Next suppliers','পরের সরবরাহকারীরা'),exact=True)
        fail='**/favorite-suppliers/window?*';flag=[False]
        def interrupt(r):
            if 'after=' in r.request.url and not flag[0]:
                flag[0]=True;r.fulfill(status=503,content_type='application/json',body='{"error":"fixture read interrupted"}')
            else:r.continue_()
        p.route(fail,interrupt);press(nxt);alert=p.locator('main [role="alert"]');expect(alert).to_be_visible();assert rows.count()==0
        press(alert.get_by_role('button'));expect(rows).to_have_count(20);p.unroute(fail,interrupt);press(nxt);expect(rows).to_have_count(14)
        sort.select_option('rating');expect(rows.first).to_contain_text('Mill 051')
        sort.select_option('listings');expect(rows.first).to_contain_text('Mill 052')
        search.fill('বগুড়া' if bn else 'Bogura');expect(rows).to_have_count(1);expect(rows.first).to_contain_text('Bogura')
        expect(rows.first).to_contain_text(label('Published listings: 3','প্রকাশিত পণ্য: ৩'));expect(rows.first).to_contain_text(label('Your orders with this supplier: 1','এই সরবরাহকারীর সঙ্গে আপনার অর্ডার: ১'))
        search.fill('Mill 054');expect(rows).to_have_count(0);expect(p.get_by_text(label('No saved suppliers match this search.','এই অনুসন্ধানে কোনো সংরক্ষিত সরবরাহকারী মেলেনি।'),exact=True)).to_be_visible()
        search.fill('Mill 055');expect(rows).to_have_count(1)
        remove=rows.first.get_by_role('button',name=label('Unfollow supplier','সরবরাহকারীকে অনুসরণ বন্ধ করুন'),exact=True)
        confirm=rows.first.get_by_role('button',name=label('Confirm unfollow','অনুসরণ বন্ধের নিশ্চয়তা দিন'),exact=True)
        press(remove)
        if ix==0:
            assert c.request.delete(target,params={'relationshipId':after_save['relationshipId']}).ok
            replacement=c.request.post(target);assert replacement.ok
            with p.expect_response(lambda r:r.request.method=='DELETE' and 'relationshipId=' in r.url) as stale:press(confirm)
            assert stale.value.status==409
            expect(remove).to_be_enabled();assert c.request.get(target).json()['data']['relationshipId']==replacement.json()['data']['id']
            press(remove)
        with p.expect_response(lambda r:r.request.method=='DELETE' and 'relationshipId=' in r.url) as gone:press(confirm)
        assert gone.value.ok;expect(rows).to_have_count(0);assert not c.request.get(target).json()['data']['following']
        assert window(c)['total']==53 and p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        c.close();print('PASS',w,'BN' if bn else 'EN','actual saved relationship → dashboard → archive, sorting, location, exact removal',flush=True)
    b.close()
db=sqlite3.connect(path);assert db.execute('SELECT count(*) FROM orders').fetchone()[0]==1 and db.execute('SELECT count(*) FROM favoriteSuppliers').fetchone()[0]==54;db.close()
