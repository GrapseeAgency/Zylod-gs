"""Read-only synthetic entrypoint rehearsal. Card UI is gated; only the explicitly confirmed synthetic reference removal writes."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');path=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-card-reference-ui-[a-zA-Z0-9-]+\.sqlite',path)
    or str(Path(path).resolve())!=path or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):raise RuntimeError('Disposable dashboard database and loopback required')
buyers=json.loads(Path(path+'.fixture.json').read_text())['buyers']
def context(b,who,w,bn):
    c=b.new_context(viewport={'width':w,'height':840})
    c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
    c.add_cookies([{'url':base,'name':'auth-token','value':who['token']}])
    c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':who['token'],'user':{'id':who['id'],'userType':'buyer'}}}))+')')
    assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
    return c

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for ix,w in enumerate([320,360,768,1440]):
        bn=w in (360,1440);who=buyers[ix];c=context(b,who,w,bn);p=c.new_page();p.set_default_timeout(60000)
        def word(en,be):return be if bn else en
        def press(el):el.focus();p.keyboard.press('Enter')
        def route(page):p.goto(base+'/?page='+page,wait_until='domcontentloaded',timeout=180000)
        writes=[]
        def listen(r):
            if r.method not in ['GET','HEAD','OPTIONS'] and re.search(r'/api/(cards|payment-methods|orders|wallet|payments|bank-accounts)(?:/|$)',r.url):writes.append((r.method,urlparse(r.url).path))
        p.on('request',listen)
        title=word('Card setup is unavailable','কার্ড যুক্ত করার সুবিধা নেই')
        route('add-card');expect(p.get_by_role('heading',name=title,exact=True)).to_be_visible(timeout=120000)
        content=p.get_by_role('heading',name=title,exact=True).locator('..');assert content.locator('input,textarea,select,form,iframe').count()==0
        route('add-payment-method');tab=p.get_by_role('button',name=word('Card','কার্ড'),exact=True);press(tab)
        expect(p.get_by_role('heading',name=title,exact=True)).to_be_visible();assert p.locator('main form:visible').count()==0
        route('payment-method');expect(p.get_by_role('heading',name=title,exact=True)).to_be_visible()
        btn=p.get_by_role('button',name=word('View saved card references','সংরক্ষিত কার্ডের তথ্য দেখুন'),exact=True)
        if ix==2:
            hit=[False]
            def interrupted(r):
                if r.request.method=='GET' and not hit[0]:
                    hit[0]=True;r.fulfill(status=503,content_type='application/json',body='{"error":"Synthetic read interrupted"}')
                else:r.continue_()
            p.route('**/api/cards',interrupted)
        press(btn)
        if ix==2:
            alert=p.get_by_role('alert').filter(has_text='Saved references could not be loaded.');expect(alert).to_be_visible()
            p.unroute('**/api/cards',interrupted);press(alert.get_by_role('button',name='Retry',exact=True))
        archive=p.get_by_role('heading',name=word('Saved card references','সংরক্ষিত কার্ডের তথ্য'),exact=True);expect(archive).to_be_visible()
        root=archive.locator('..');removeLabel=word('Remove reference','সংরক্ষিত তথ্য সরান')
        refs=root.get_by_role('button',name=removeLabel,exact=True);expect(refs).to_have_count(2);assert not any(x in root.inner_text() for x in ['Commercial Cardholder','12/28','Visa'])
        assert root.locator('form,input,select,textarea,iframe').count()==0
        row=root.locator('li').filter(has_text='••000'+str(ix));expect(row).to_have_count(1)
        press(row.get_by_role('button',name=removeLabel,exact=True));press(row.get_by_role('button',name=word('Keep reference','তথ্য রাখুন'),exact=True));assert writes==[]
        press(row.get_by_role('button',name=removeLabel,exact=True));confirm=row.get_by_role('button',name=word('Confirm removal','সরানো নিশ্চিত করুন'),exact=True)
        if ix==1:
            def lost(r):
                if r.request.method=='DELETE':
                    reply=r.fetch();assert reply.ok;r.abort()
                else:r.continue_()
            p.route('**/api/cards/suffix-1',lost)
        with p.expect_response(lambda r:r.request.method=='GET' and urlparse(r.url).path=='/api/cards'):press(confirm)
        expect(refs).to_have_count(1);expect(root.get_by_role('status')).to_contain_text(word('Removal was not confirmed.','তথ্য সরানো নিশ্চিত হয়নি।') if ix==1 else word('Reference removed.','সংরক্ষিত তথ্য সরানো হয়েছে।'))
        assert writes==[('DELETE','/api/cards/suffix-'+str(ix))],writes
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        c.close();print(str(w)+' '+('bn' if bn else 'en')+': both card setup entries gated, source-only archive, keyboard keep/remove/reload, no enrollment/payment write')
    guest=b.new_context(viewport={'width':360,'height':840})
    guest.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
    gp=guest.new_page();gp.goto(base+'/?page=credit-debit-cards',wait_until='domcontentloaded',timeout=180000)
    expect(gp.get_by_text(re.compile('Sign in to view saved card references|সংরক্ষিত কার্ডের তথ্য দেখতে সাইন ইন করুন')).first).to_be_visible(timeout=120000)
    assert gp.get_by_role('button',name=re.compile('^Remove reference$|^সংরক্ষিত তথ্য সরান$')).count()==0
    guest.close();b.close()
with sqlite3.connect('file:'+path+'?mode=ro',uri=True) as cx:
    assert cx.execute('SELECT count(*) FROM paymentMethods').fetchone()[0]==4
    assert all(cx.execute('SELECT count(*) FROM '+t).fetchone()[0]==0 for t in ['orders','payments','walletTopups','outboundTransferRecords'])
