"""Sign in as an operator-created driver; inspect only own synthetic shipment assignments."""
import json,os,re,secrets,sqlite3,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import expect,sync_playwright
base=os.environ['QA_BASE'];f=Path(sys.argv[1]).resolve();file=Path(os.environ['DATABASE_URL'].removeprefix('file:')).resolve()
if os.getenv('ZYLOD_QA_DISPOSABLE_DB')!='1' or not re.fullmatch(r'https://127\.0\.0\.1:\d+',base) or not re.fullmatch(r'/tmp/zylod-driver-desk-[\w-]+\.sqlite',str(file)) or f.parent.parent!=Path('/tmp') or not f.parent.name.startswith('zylod-driver-desk-'):raise ValueError('Use only fresh private loopback fixture.')
actors=json.loads(f.read_text());db=sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_BINARY'])
 with b.new_context(ignore_https_errors=True) as operator:
  headers={'Authorization':'Bearer '+actors['admin']};drivers=[];reader={'Authorization':'Bearer '+actors['buyer']}
  for n in range(2):
   email='driver-'+str(n)+'@local-fixture.invalid';password=secrets.token_urlsafe(18)+'9c!';r=operator.request.post(base+'/api/admin/deliveries/drivers',data={'email':email,'password':password},headers=headers)
   assert r.ok,r.status;drivers.append((r.json()['driver']['id'],email,password))
  for n in range(23):
   sub='desk-'+str(n).zfill(2);r=operator.request.post(base+'/api/admin/deliveries/assignments',data={'driverId':drivers[0][0],'subOrderId':sub},headers=headers);assert r.ok,r.status
   if n==0:
    assignment=r.json()['assignment']['id'];m=operator.request.post(base+'/api/delivery/orders/o/messages',headers={**reader,'Idempotency-Key':secrets.token_urlsafe(24)},data={'subOrderId':sub,'expectedAssignmentId':assignment,'text':'Original assigned receiving gate.'});assert m.status==201
   if n<22:assert operator.request.post(base+'/api/admin/deliveries/assignments',data={'driverId':drivers[1][0],'subOrderId':sub},headers=headers).ok
  assert operator.request.get(base+'/api/delivery/assignments',headers=reader).status==403
  for width,bn in [(320,True),(360,False),(768,True),(1440,False)]:
   role,id=drivers[0],drivers[0][0];w=lambda e,b:b if bn else e
   with b.new_context(ignore_https_errors=True,viewport={'width':width,'height':850}) as c:
    c.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc and urlsplit(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
    p=c.new_page();p.set_default_timeout(18000);p.goto(base+'/?page=login',wait_until='domcontentloaded')
    p.locator('#login-email').fill(role[1]);p.locator('#login-password').fill(role[2]);p.locator('form').filter(has=p.locator('#login-password')).locator('button[type=submit]').click()
    expect(p).to_have_url(re.compile('page=delivery-chat'));assert c.request.get(base+'/api/profile/me').json()['data']['id']==id
    loc=c.request.patch(base+'/api/profile/language',data={'language':'bn' if bn else 'en'});assert loc.ok;p.reload(wait_until='domcontentloaded')
    book=p.get_by_role('region',name=w('My driver assignments','আমার চালকের দায়িত্ব'));expect(book.get_by_role('listitem')).to_have_count(1);expect(book).to_contain_text('desk-22')
    raw=c.request.get(base+'/api/delivery/assignments?view=history&limit=10').json()['data'];assert len(raw['items'])==10 and raw['nextCursor'];assert all('driverId' not in x and 'email' not in x and 'buyerId' not in x for x in raw['items'])
    book.get_by_role('button',name=w('Assignment history','দায়িত্বের ইতিহাস')).click();expect(book.get_by_role('listitem')).to_have_count(20);book.get_by_role('button',name=w('More assignments','আরও দায়িত্ব')).click();expect(book.get_by_role('listitem')).to_have_count(23)
    book.get_by_role('listitem').filter(has_text='desk-00').get_by_role('button').click();expect(p.get_by_text('Original assigned receiving gate.',exact=True)).to_be_visible();expect(p.locator('#shipment-draft')).to_have_count(0)
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+2');print('PASS',width,'BN' if bn else 'EN','actual email sign-in, current assignment, 23 past own assignments, exact retired thread.')
 b.close()
for table in ['payments','walletTransactions','orderTracking']:assert db.execute('select count(*) from '+table).fetchone()[0]==0
assert db.execute('select count(*) from deliveryThreadMessages').fetchone()[0]==1
