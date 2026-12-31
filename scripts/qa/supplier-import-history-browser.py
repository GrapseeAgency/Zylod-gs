"""Visible supplier CSV history, integrity, search and stable continuations on an isolated database."""
import json, os, re, sqlite3, sys, time, uuid
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from playwright.sync_api import expect, sync_playwright

base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();fixture=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-storefront-terms-import-[\w-]+\.sqlite',str(file)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-storefront-browser-'):raise ValueError('Only an isolated supplier-import fixture may be seeded')
f=json.loads(fixture.read_text());db=sqlite3.connect(file);db.execute('pragma foreign_keys=on')
symbols=('wallets','walletTransactions','payments','orders','products')
def non_locale_audits():return dict(db.execute("select action,count(*) from auditLogs where action<>'user_settings_updated' group by action"))
old_audits=non_locale_audits()
before={t:db.execute('select count(*) from '+t).fetchone()[0] for t in symbols}
owner,other=[s['id'] for s in f['sellers'][:2]]
assert db.execute('select count(*) from supplierProfiles where id in (?,?)',(owner,other)).fetchone()[0]==2
assert not db.execute("select count(*) from sellerBulkUploads where id like 'arch-qa-%'").fetchone()[0]
today=int(time.time())*1000
def seed(i,oid,name,state='completed',total=2,created=2,failed=0,errors=None):
    db.execute('insert into sellerBulkUploads(id,supplierId,fileName,status,totalRows,successCount,failureCount,errors,createdAt) values(?,?,?,?,?,?,?,?,?)',
               ('arch-qa-'+str(i).zfill(3),oid,name,state,total,created,failed,errors,today if i>4 else today-60000))
for i in range(5,65):seed(i,owner,'QA register '+str(i)+'.csv')
seed(0,owner,'QA register পুরোনো হিসাব.csv','processing',3,0,0,None)
seed(1,owner,'QA register তাঁত-বিবরণ.csv','completed',2,1,1,'[truncated')
seed(2,owner,'QA register তাঁত-সারি.csv','completed',3,1,2,json.dumps([{'row':2,'error':'Missing category'},{'row':3,'error':'Invalid unit'}]))
seed(3,owner,'QA register 3.csv','completed',12,1,0,None)
seed(4,owner,'QA register পুরোনো রেকর্ড.csv','imported_v1',0,0,0,None)
seed(100,other,'QA register private-other.csv')
db.commit()
api=base+'/api/supplier/bulk-upload'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
    with b.new_context() as c:
        c.add_cookies([{'url':base,'name':'auth-token','value':f['sellers'][0]['token']}])
        def get(p):return c.request.get(api+'?'+urlencode(p))
        # First 50 remains compatible; traverse equal timestamps, even after deleting boundary row.
        legacy=c.request.get(api).json();assert len(legacy['data'])==50
        q={'q':'QA register','limit':19};data=get(q).json();assert data['page']['matching']==65 and data['page']['nextCursor']
        got=[v['id'] for v in data['data']];anchor=got[-1];cur=data['page']['nextCursor']
        assert get({**q,'q':'তাঁত','cursor':cur}).status==400
        assert get({**q,'cursor':'not-an-archive-anchor'}).status==400
        with b.new_context() as s2:
            s2.add_cookies([{'url':base,'name':'auth-token','value':f['sellers'][1]['token']}])
            assert s2.request.get(api+'?'+urlencode({**q,'cursor':cur})).status==400
            assert [x['id'] for x in s2.request.get(api+'?q=QA%20register').json()['data']]==['arch-qa-100']
        db.execute('delete from sellerBulkUploads where id=? and supplierId=?',(anchor,owner));db.commit()
        while cur:
            data=get({**q,'cursor':cur}).json();got.extend(v['id'] for v in data['data']);cur=data['page']['nextCursor']
        assert len(got)==len(set(got))==65 and 'arch-qa-000' in got and 'arch-qa-100' not in got
        byid={u['id']:u for u in get({'q':'QA register তাঁত'}).json()['data']}
        assert byid['arch-qa-001']['outcome']=='partial' and not byid['arch-qa-001']['detailComplete'] and not byid['arch-qa-001']['errors']
        assert byid['arch-qa-002']['errors']==[{'row':2,'error':'Missing category'},{'row':3,'error':'Invalid unit'}] and byid['arch-qa-002']['detailComplete']
        assert [x['outcome'] for x in get({'q':'QA register পুরোনো','status':'other'}).json()['data']]==['unconfirmed']
        assert get({'q':'QA register 3.csv'}).json()['data'][0]['outcome']=='unconfirmed'
        print('PASS HTTP: legacy 50, all 65 through a deleted tied anchor, supplier/filter isolation, malformed row and historical count reconciliation.')
    for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
        w=lambda en,b:b if bn else en
        with b.new_context(viewport={'width':width,'height':840}) as c:
            c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
            c.add_cookies([{'url':base,'name':'auth-token','value':f['sellers'][0]['token']}])
            account=c.request.get(base+'/api/profile/me').json()['data']['id'];assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
            c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'user':{'id':account,'userType':'supplier'},'token':f['sellers'][0]['token']}}))+')')
            p=c.new_page();p.set_default_timeout(20000)
            fail={'next':False}
            def endpoint(r):
                if fail['next'] and 'cursor=' in r.request.url:
                    fail['next']=False;r.abort()
                else:r.continue_()
            c.route(api+'?**',endpoint)
            p.goto(base+'/?page=bulk-upload-history',wait_until='domcontentloaded')
            heading=p.get_by_role('heading',name=w('Upload history','আপলোডের ইতিহাস'));expect(heading).to_be_visible()
            main=p.get_by_role('main').filter(has=heading).last
            search=main.get_by_role('textbox',name=w('File name','ফাইলের নাম'));search.fill('QA register');search.press('Enter')
            entries=main.locator('ul').first.get_by_role('listitem');expect(entries).to_have_count(20)
            first=entries.first.inner_text();load=main.get_by_role('button',name=w('Load older imports','পুরোনো আমদানি দেখুন'))
            fail['next']=True;load.click();retry=main.get_by_role('button',name=w('Retry','আবার চেষ্টা করুন'),exact=True);expect(retry).to_be_visible()
            assert first==entries.first.inner_text();expect(entries).to_have_count(20);expect(search).to_have_value('QA register')
            retry.click();expect(entries).to_have_count(40);load.click();expect(entries).to_have_count(60);load.click();expect(entries).to_have_count(64)
            expect(main.get_by_text('QA register private-other.csv')).to_have_count(0)
            historic=main.get_by_role('button',name=re.compile('QA register পুরোনো হিসাব'));historic.click()
            expect(main.get_by_text(w('No final result has been recorded.','চূড়ান্ত ফল এখনো নথিভুক্ত হয়নি।'))).to_be_visible()
            search.fill('তাঁত');search.press('Enter');expect(entries).to_have_count(2)
            main.get_by_role('button',name=re.compile('তাঁত-বিবরণ')).click()
            expect(main.get_by_text(w('Complete row-error details are unavailable.','সারির ত্রুটির সম্পূর্ণ বিবরণ পাওয়া যাচ্ছে না।'))).to_be_visible()
            main.get_by_role('button',name=re.compile('তাঁত-সারি')).click();expect(main.get_by_text('Missing category',exact=False)).to_be_visible()
            main.get_by_role('button',name=w('Clear filters','ফিল্টার মুছুন')).click()
            main.get_by_role('combobox',name=w('Recorded status','নথিভুক্ত অবস্থা')).select_option('other')
            expect(main.get_by_role('button',name=re.compile('পুরোনো রেকর্ড'))).to_be_visible()
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
            print('PASS',width,'BN' if bn else 'EN','64 scoped files, interrupted page retains first 20, genuine processing/history status, Bangla filename and individual row failures.')
    assert before=={t:db.execute('select count(*) from '+t).fetchone()[0] for t in symbols}
    assert non_locale_audits()==old_audits
    # A legacy record is not proof of a new processing result. Exercise the actual CSV processor too.
    with b.new_context() as writer:
        writer.add_cookies([{'url':base,'name':'auth-token','value':f['sellers'][0]['token']}])
        cat=writer.request.get(base+'/api/products/'+f['first']).json()['data']['categoryId']
        csv='name,categoryId,unit,moq,basePrice,stockQuantity\n'
        for i,want in enumerate(['partial','failed']):
            valid='QA archive prototype,'+cat+',kg,2.25,23.75,50\n' if i==0 else ''
            body={'fileName':'New QA register '+want+'.csv','csv':csv+valid+'Unknown category,qa-no-category,kg,2.25,23.75,50'}
            key={'Idempotency-Key':str(uuid.uuid4())}
            filed=writer.request.post(api,data=body,headers=key)
            assert filed.status==(201 if i==0 else 422)
            source=filed.json()['data'];assert (source['successCount'],source['failureCount'])==((1,1) if i==0 else (0,1))
            assert source['detailComplete'] and len(source['errors'])==1
            again=writer.request.post(api,data=body,headers=key)
            assert again.status==(200 if i==0 else 422) and again.json()['data']['replayed'] and again.json()['data']['uploadId']==source['uploadId']
            row=writer.request.get(api+'?'+urlencode({'q':body['fileName']})).json()['data']
            assert len(row)==1 and row[0]['id']==source['uploadId'] and row[0]['outcome']==want and row[0]['errors']==source['errors']
        assert db.execute("select count(*) from products where supplierId=? and name='QA archive prototype' and isApproved=0",(owner,)).fetchone()[0]==1
        print('PASS real processor: one pending-moderation product, one total rejection, immutable same-file replay and archive showing precise failed rows.')
    expected=dict(old_audits);expected['seller_bulk_upload_processed']=expected.get('seller_bulk_upload_processed',0)+2;assert non_locale_audits()==expected
    assert db.execute('select count(*) from products').fetchone()[0]==before['products']+1
    b.close()
assert {t:db.execute('select count(*) from '+t).fetchone()[0] for t in symbols if t not in ('products','auditLogs')}=={t:before[t] for t in symbols if t not in ('products','auditLogs')}
