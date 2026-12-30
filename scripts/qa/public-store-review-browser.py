"""Real storefront Reviews tab with a >50 row public archive and old signed-in reviews."""
import json, os, re, sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
path=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-store-reviews-[a-zA-Z0-9-]+\.sqlite',path)
    or str(Path(path).resolve())!=path or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):
    raise RuntimeError('Dedicated review fixture and loopback required')
fixture=json.loads(Path(path+'.fixture.json').read_text());sid=fixture['supplierId'];uri=base+'/api/suppliers/'+sid
def network(c):
    c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
def press(p,item):expect(item).to_be_enabled(timeout=90000);item.focus();p.keyboard.press('Enter')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    guest=b.new_context();network(guest)
    def window(c,after=None):
        r=c.request.get(uri+'/review-window',params={'after':after} if after else {});assert r.ok,str(r.status);return r.json()['data']
    original=window(guest);expected=sum(i%5+1 for i in range(63))/63
    assert abs(original['average']-expected)<1e-12 and original['total']==63 and original['mine'] is None and not original['canWrite']
    for a in [base+'/api/supplier/storefront?supplierId='+sid,uri]:
        d=guest.request.get(a).json()['data'];assert (d['ratingAvg'],d['ratingCount'])==(round(expected,1),63)
    public_profile=guest.request.get(uri).json()['data']
    assert set(public_profile)=={'id','companyName','verificationStatus','ratingAvg','ratingCount','productCount','warehouseCity','warehouseDistrict','additionalLocations','createdAt','memberSince','reviews'}
    assert public_profile['reviews'][0]['buyer']=={'name':'Anonymous'}
    assert all(x['buyerName'] is None for x in original['items'])
    seen=[];page=original
    while True:
        seen.extend(r['id'] for r in page['items']);assert not any(r['mine'] for r in page['items'])
        if not page['nextCursor']:break
        page=window(guest,page['nextCursor'])
    assert len(seen)==len(set(seen))==63 and seen[-1]=='record-review-fixture-001'
    guest.close()
    for ix,width in enumerate([320,360,768,1440]):
        bn=width in (360,1440);owner=fixture['buyers'][ix]
        c=b.new_context(viewport={'width':width,'height':840});network(c)
        c.add_cookies([{'url':base,'name':'auth-token','value':owner['token']}])
        c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':owner['token'],'user':{'id':owner['id'],'userType':'buyer'}}}))+')')
        assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
        p=c.new_page();p.set_default_timeout(60000);p.goto(base+'/?page=seller-storefront&supplierId='+sid,wait_until='domcontentloaded',timeout=180000)
        expect(p.get_by_role('heading',name='Jute Packing Works')).to_be_visible(timeout=120000)
        tab=p.get_by_role('tab',name=re.compile('^পর্যালোচনা' if bn else '^Reviews'));press(p,tab)
        panel=p.get_by_role('tabpanel');own=panel.get_by_role('complementary');expect(own).to_contain_text('Recorded sack review '+str(ix+1).zfill(3))
        archive=panel.locator('[aria-label="'+('পর্যালোচনা, নতুনগুলো আগে' if bn else 'Reviews, newest first')+'"]')
        expect(archive.get_by_role('article')).to_have_count(20);assert 'Recorded sack review '+str(ix+1).zfill(3) not in archive.inner_text()
        older=panel.get_by_role('button',name='পুরোনো পর্যালোচনা' if bn else 'Older reviews',exact=True)
        newer=panel.get_by_role('button',name='নতুন পর্যালোচনা' if bn else 'Newer reviews',exact=True)
        fail='**/review-window?after=*';p.route(fail,lambda r:r.fulfill(status=503,content_type='application/json',body='{"error":"fixture read interrupted"}'),times=1)
        press(p,older);expect(panel.get_by_role('alert')).to_be_visible();assert archive.count()==0
        press(p,panel.get_by_role('alert').get_by_role('button'));expect(archive.get_by_role('article')).to_have_count(20)
        press(p,older);expect(archive.get_by_role('article')).to_have_count(20);press(p,older);expect(archive.get_by_role('article')).to_have_count(3)
        press(p,newer);expect(archive.get_by_role('article')).to_have_count(20)
        press(p,newer);expect(archive.get_by_role('article')).to_have_count(20);press(p,newer);expect(archive.get_by_role('article')).to_have_count(20)
        remove='আমার পর্যালোচনা সরান' if bn else 'Remove my review';confirm='সরানো নিশ্চিত করুন' if bn else 'Confirm removal'
        press(p,own.get_by_role('button',name=remove,exact=True))
        if ix==0:
            assert c.request.delete(uri+'/reviews',params={'reviewId':owner['reviewId']}).ok
            replacement=c.request.post(uri+'/reviews',data={'rating':2,'comment':'Replacement from another tab'});assert replacement.status==201
        with p.expect_response(lambda r:r.request.method=='DELETE' and '/reviews?reviewId=' in r.url) as result:
            press(p,own.get_by_role('button',name=confirm,exact=True))
        if ix==0:
            assert result.value.status==409
            expect(archive.get_by_role('article').filter(has_text='Replacement from another tab')).to_be_visible()
            assert window(c)['mine']['id']==replacement.json()['data']['id']
        else:
            assert result.value.ok
            write=panel.get_by_role('button',name='পর্যালোচনা লিখুন' if bn else 'Write a review');press(p,write)
            dialog=p.get_by_role('dialog');press(p,dialog.get_by_role('button',name='৪' if bn else '4',exact=True))
            comment='বস্তার সেলাই ভালো। '+str(width);dialog.get_by_role('textbox').fill(comment)
            publish=dialog.get_by_role('button',name='পর্যালোচনা প্রকাশ করুন' if bn else 'Publish review',exact=True)
            if ix==2:
                recorded_ids=[]
                def lose_ack(r):
                    response=r.fetch();assert response.status==201;recorded_ids.append(response.json()['data']['id']);r.abort()
                p.route('**/fixture-jute-store/reviews',lose_ack)
                press(p,publish);expect(dialog.get_by_role('alert')).to_be_visible()
                assert dialog.get_by_role('textbox').input_value()==comment
                press(p,dialog.get_by_role('button',name='Check my saved review',exact=True))
                expect(panel.get_by_text('Your saved review matches this draft.',exact=True)).to_be_visible()
                assert len(recorded_ids)==1;review_id=recorded_ids[0]
                p.unroute('**/fixture-jute-store/reviews',lose_ack)
            else:
                with p.expect_response(lambda r:r.request.method=='POST' and r.url==uri+'/reviews') as posted:press(p,publish)
                assert posted.value.status==201;review_id=posted.value.json()['data']['id']
            expect(archive.get_by_role('article').filter(has_text=comment)).to_be_visible()
            recorded=window(c);assert recorded['mine']['id']==review_id and recorded['mine']['rating']==4
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        c.close()
        print('PASS',width,'BN' if bn else 'EN','all 63 reviews, page retry, own older review and exact removal/replacement')
    db=sqlite3.connect(path);assert db.execute('SELECT count(*) FROM orders').fetchone()[0]==63 and db.execute('SELECT count(*) FROM supplierReviews').fetchone()[0]==63
    assert db.execute("SELECT count(*) FROM auditLogs WHERE action='supplier_review_removed' AND entityId LIKE 'record-review-fixture-%'").fetchone()[0]==4
    db.close();b.close()
