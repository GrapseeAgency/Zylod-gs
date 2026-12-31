"""Run only against a fresh private local fixture. Text is synthetic, not a legal document."""
import json,os,re,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
base=os.environ['QA_BASE'];file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve();fixture=Path(sys.argv[1]).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'http://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-trade-terms-[\w-]+\.sqlite',str(file)) or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-trade-terms-'):raise ValueError('Fresh loopback fixture required')
f=json.loads(fixture.read_text());u=f['buyer'];db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
types=['wholesale_terms','buyer_terms','supplier_terms','wholesale_agreement']
pages=['wholesale-terms','buyer-terms','seller-terms','wholesale-agreement']
ens=['Wholesale terms','Buyer terms','Supplier terms','Wholesale agreement'];bns=['পাইকারি বাণিজ্যের শর্ত','ক্রেতার শর্ত','সরবরাহকারীর শর্ত','পাইকারি বাণিজ্যের চুক্তিপত্র']
with sync_playwright() as pw:
 api=pw.request.new_context(base_url=base,extra_http_headers={'Authorization':'Bearer '+f['adminToken']})
 slots=api.get('/api/admin/legal').json()['data'];assert set(types).issubset({s['docType'] for s in slots})
 assert all(api.get('/api/legal/'+t).status==404 for t in types)
 def publish(t,n='',active=True):
  # Readable markers only; no real legal or agreement content is authored.
  value={'titleEn':'Published fixture '+t,'titleBn':'প্রকাশিত নমুনা '+t,'contentEn':'Operator fixture '+t+' '+n+' '+'A'*92,'contentBn':('পরীক্ষার প্রকাশিত নথি '+t+' '+n+' '+'ক'*92 if t!='supplier_terms' else None),'version':'5.0','effectiveDate':'2026-01-01T22:00:00.000Z','isActive':active}
  r=api.put('/api/admin/legal/'+t,data=value);assert r.status==200,(t,r.text())
  return value
 baseline=publish('terms_of_service');publish('privacy_policy')
 generalRevision=api.get('/api/legal/terms_of_service').json()['data']['document']['revisionId']
 for t in types+['return_policy','refund_policy']:publish(t)
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 for w,bn in [(320,True),(360,False),(768,True),(1440,False)]:
  with b.new_context(viewport={'width':w,'height':860}) as c:
   c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
   c.add_cookies([{'url':base,'name':'auth-token','value':u['token']}])
   assert c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'}).ok
   c.add_init_script('localStorage.setItem("b2b-auth-storage",'+json.dumps(json.dumps({'version':0,'state':{'isAuthenticated':True,'token':u['token'],'user':{'id':u['id'],'userType':'buyer'}}}))+')')
   p=c.new_page();p.set_default_timeout(20000)
   for i,t in enumerate(types):
    if i==0:p.goto(base+'/?page='+pages[0],wait_until='domcontentloaded')
    else:p.get_by_role('navigation',name='সংশ্লিষ্ট পৃষ্ঠা' if bn else 'Related pages').get_by_role('button',name=(bns if bn else ens)[i],exact=True).click()
    heading=p.get_by_role('heading',name=(bns if bn else ens)[i],exact=True);expect(heading.first).to_be_visible()
    doc=p.get_by_role('region',name='প্রকাশিত নথি' if bn else 'Published document');pre='পরীক্ষার প্রকাশিত নথি ' if bn and t!='supplier_terms' else 'Operator fixture '
    expect(doc).to_contain_text(pre+t);expect(doc).to_contain_text('5.0')
    expect(doc.locator('time')).to_have_attribute('datetime','2026-01-01T22:00:00.000Z')
    expect(doc.locator('time')).to_contain_text('২' if bn else '2 Jan')
    if bn and t=='supplier_terms':expect(doc).to_contain_text('প্রকাশিত বিবরণটি ইংরেজিতে দেওয়া আছে।')
    q=p.locator('summary').filter(has_text=('পরীক্ষার প্রশ্ন ' if bn else 'Fixture question ')+t);q.click();expect(p.get_by_text(('প্রকাশিত উত্তর ' if bn else 'Published answer ')+t,exact=True)).to_be_visible()
    assert 'Hidden question' not in p.locator('body').inner_text()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
   # Only FAQs remain on withdrawal of a dedicated agreement. Generic wholesale
   # terms must never be shown as an agreement or an accepted document.
   publish('wholesale_agreement',active=False);p.reload(wait_until='domcontentloaded')
   expect(p.get_by_text('এখানে পাইকারি বাণিজ্যের কোনো চুক্তিপত্র প্রকাশিত নেই।' if bn else 'No wholesale agreement document is published here.',exact=True)).to_be_visible()
   expect(p.locator('summary').filter(has_text=('পরীক্ষার প্রশ্ন ' if bn else 'Fixture question ')+'wholesale_agreement')).to_be_visible()
   assert 'default: 72 hours' not in p.locator('body').inner_text() and 'Operator fixture wholesale_terms' not in p.locator('body').inner_text()
   stamp='R'+str(w);publish('wholesale_agreement',stamp)
   target=base+'/api/legal/wholesale_agreement';p.route(target,lambda r:r.abort(),times=1);p.reload(wait_until='domcontentloaded')
   expect(p.get_by_role('alert').filter(has_text=('নীতির নথি লোড করা যায়নি।' if bn else 'The policy could not be loaded.'))).to_be_visible()
   p.get_by_role('button',name='আবার চেষ্টা করুন' if bn else 'Try again',exact=True).first.click()
   expect(p.get_by_role('region',name='প্রকাশিত নথি' if bn else 'Published document')).to_contain_text(stamp)
   for page,t in [('return-policy','return_policy'),('refund-policy','refund_policy')]:
    p.goto(base+'/?page='+page,wait_until='domcontentloaded')
    expect(p.get_by_role('region',name='প্রকাশিত নথি' if bn else 'Published document')).to_contain_text(('পরীক্ষার প্রকাশিত নথি ' if bn else 'Operator fixture ')+t)
   print('PASS',w,'BN' if bn else 'EN',': four independent live policy slots, scoped FAQ, language fallback, withdrawal, same-version revision, retry and both unchanged return/refund entrypoints.')
 b.close()
 assert api.get('/api/legal/terms_of_service').json()['data']['document']['revisionId']==generalRevision
 assert db.execute('select count(*) from registrationPolicyReceipts').fetchone()[0]==0
 print('PASS viewing role-specific information neither changed registration terms nor recorded agreement/consent.')
