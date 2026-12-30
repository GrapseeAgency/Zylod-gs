"""Read-only synthetic entrypoint rehearsal. The money tables must be unchanged after navigation."""
import json,os,re,sqlite3
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('QA_BASE','http://127.0.0.1:3548');path=os.environ.get('DATABASE_URL','').removeprefix('file:')
if (os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'/tmp/zylod-saved-listing-dashboard-[a-zA-Z0-9-]+\.sqlite',path)
    or str(Path(path).resolve())!=path or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base)):raise RuntimeError('Disposable dashboard database and loopback required')
buyers=json.loads(Path(path+'.fixture.json').read_text())['buyers']
def context(b,who,w,bn):
    c=b.new_context(viewport={'width':w,'height':840})
    c.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
    c.add_cookies([{'url':base,'name':'auth-token','value':who['token']}])
    c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':who['token'],'user':{'id':who['id'],'userType':'buyer'}}}))+')')
    assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
    return c
def source():
    with sqlite3.connect('file:'+path+'?mode=ro',uri=True) as cx:
        return {s:cx.execute('SELECT * FROM '+s+' ORDER BY id').fetchall() for s in ('wishlists','products','productVariants','productPriceTiers','orders','payments')}
before=source()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
    other=context(b,buyers[1],1280,False);result=other.request.get(base+'/api/buyer/dashboard').json()['data']
    assert [r['id'] for r in result['savedListingPreviews']]==['other-save'];other.close()
    for w in [320,360,768,1440]:
        bn=w in (360,1440);c=context(b,buyers[0],w,bn);p=c.new_page();p.set_default_timeout(60000)
        d=c.request.get(base+'/api/buyer/dashboard').json()['data'];rows=d['savedListingPreviews'];assert len(rows)==d['stats']['wishlistCount']==5
        assert [r['id'] for r in rows]==['saved-4','saved-3','saved-2','saved-1','saved-0']
        archive=c.request.get(base+'/api/wishlist',params={'limit':5}).json()['data']
        for row in rows:
            canonical=next(r for r in archive if r['id']==row['id'])['product']['purchaseTerms']
            assert row['purchaseTerms']==canonical
        pack,measure,split,withdrawn,foreign=rows
        assert [pack['purchaseTerms'][k] for k in ('min','max','goods')]==[74.55,80,None] and pack['bundleSize']==12 and pack['moq']==2
        assert measure['purchaseTerms']['goods']==37.13 and measure['purchaseTerms']['min']==4.50 and measure['moq']==8.25
        assert not split['purchaseTerms']['available'] and withdrawn['name'] is None and withdrawn['productId'] is None
        assert not foreign['purchaseTerms']['available'] and foreign['currency']=='USD' and 'Unpublished replacement label' not in str(d)
        assert [x['price'] for x in d['wishlistItems']]==[4.5]
        p.goto(base+'/?page=buyer-dashboard',wait_until='domcontentloaded',timeout=180000)
        def label(a,b):return b if bn else a
        def money(v):return p.evaluate("""([v,loc])=>new Intl.NumberFormat(loc,{style:'currency',currency:'BDT',currencyDisplay:'narrowSymbol',minimumFractionDigits:2,maximumFractionDigits:2}).format(v)""",[v,'bn-BD' if bn else 'en-BD'])
        panel=p.get_by_role('list',name=label('Saved product previews','সংরক্ষিত পণ্যের সারাংশ'),exact=True);items=panel.locator(':scope>li');expect(items).to_have_count(5,timeout=120000)
        for val in [74.55,80]:expect(items.nth(0)).to_contain_text(money(val))
        expect(items.nth(0)).to_contain_text(label('bundle (12 pcs)','বান্ডিল (১২ পিস)'));expect(items.nth(0)).not_to_contain_text(money(12))
        expect(items.nth(1)).to_contain_text(label('8.25 kg','৮.২৫ কেজি'));expect(items.nth(1)).to_contain_text(money(37.13))
        expect(items.nth(2)).to_contain_text(label('No current price','বর্তমান মূল্য পাওয়া যাচ্ছে না'));expect(items.nth(2)).not_to_contain_text(money(4.2))
        expect(items.nth(4)).to_contain_text('USD');expect(items.nth(4)).not_to_contain_text(money(20))
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
        if w in [320,1440]:
            link=items.nth(0).get_by_role('button');link.focus();p.keyboard.press('Enter');p.wait_for_url(re.compile(r'(?=.*page=product-detail)(?=.*productId=pack)'))
        else:
            link=items.nth(3).get_by_role('button');link.focus();p.keyboard.press('Enter');p.wait_for_url(re.compile(r'page=wishlist(?:&|$)'))
        c.close();print(f'{w} '+('bn' if bn else 'en')+': option range /12 pcs, measured minimum and goods, split stock and unpublished gate, no USD conversion')
    b.close()
assert before==source()
