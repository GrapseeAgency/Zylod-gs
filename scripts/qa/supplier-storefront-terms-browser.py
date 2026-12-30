"""Actual public supplier storefront -> full catalog -> exact PDP, no external services."""
import json,os,re,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
fixture=Path(sys.argv[1]).resolve()
if os.environ.get('ZYLOD_QA_DISPOSABLE_DB')!='1' or fixture.parent.parent!=Path('/tmp') or not fixture.parent.name.startswith('zylod-storefront-browser-'):raise RuntimeError('Dedicated storefront fixture required')
base=os.environ.get('QA_BASE','http://127.0.0.1:3548')
if not re.fullmatch(r'http://127\.0\.0\.1:\d+',base):raise RuntimeError('Loopback only')
f=json.loads(fixture.read_text())
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,360,768,1440]:
  bn=width in [360,1440]
  ctx=b.new_context(viewport={'width':width,'height':840})
  ctx.add_init_script('localStorage.setItem("zylod:device-prefs:v1",'+json.dumps(json.dumps({'language':'bn' if bn else 'en'}))+')')
  ctx.route('**/*',lambda r:r.continue_() if urlparse(r.request.url).hostname=='127.0.0.1' and urlparse(r.request.url).path!='/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
  page=ctx.new_page();page.set_default_timeout(60000)
  page.goto(base+'/?page=seller-storefront&supplierId='+f['supplierId'],wait_until='domcontentloaded',timeout=180000)
  expect(page.get_by_text('প্রকাশিত পণ্য: ৩০' if bn else 'Published listings: 30',exact=True)).to_be_visible(timeout=120000)
  for stage in ['preview','full']:
   p=page.locator('a[href*="product-detail"]').filter(has=page.get_by_role('heading',name='Cotton pack',exact=True))
   expect(p).to_be_visible(timeout=120000)
   expect(p).to_contain_text('২ বান্ডিল (১২ পিস)' if bn else '2 bundle (12 pcs)')
   expect(p).to_contain_text('৳৭০.২৫ / বান্ডিল (১২ পিস)' if bn else '৳70.25 / bundle (12 pcs)')
   for name in ['Split-stock trim','Foreign base cloth','Unconfirmed old pack']:
    link=page.locator('a[href*="product-detail"]').filter(has=page.get_by_role('heading',name=name,exact=True))
    expect(link).to_contain_text('এই ন্যূনতম পরিমাণে টাকায় নিশ্চিত দর নেই' if bn else 'No confirmed BDT price at this minimum')
    assert '৳' not in link.inner_text()
   measured=page.locator('a[href*="product-detail"]').filter(has=page.get_by_role('heading',name='Measured cotton',exact=True))
   expect(measured).to_contain_text('৮.২৫ কেজি' if bn else '8.25 kg')
   expect(measured).to_contain_text('৳৪.৫০' if bn else '৳4.50')
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),(stage,width,'overflow')
   if stage=='preview':
    assert page.get_by_role('heading',name='Last published trim',exact=True).count()==0
    expect(page.get_by_text('এখানে প্রদর্শিত পণ্য: ২৪ / ৩০' if bn else 'Visible in this preview: 24 / 30',exact=True)).to_be_visible()
    browse=page.get_by_role('button',name='সরবরাহকারীর সম্পূর্ণ ক্যাটালগ দেখুন' if bn else 'Browse the full supplier catalog')
    browse.focus();page.keyboard.press('Enter')
  last=page.get_by_role('heading',name='Last published trim',exact=True)
  # Infinite scrolling and the keyboard-accessible button use the same guarded append.
  for _ in range(3):
   if last.count()>0:break
   more=page.get_by_role('button',name=re.compile('Load more listings|আরও পণ্য দেখুন'))
   if more.count()==0:
    page.wait_for_timeout(150);continue
   try: more.focus();page.keyboard.press('Enter')
   except Exception:
    if not last.count():raise
   page.wait_for_timeout(300)
  expect(last).to_be_visible(timeout=30000)
  link=page.locator('a[href*="product-detail"]').filter(has=last)
  assert link.get_attribute('href').endswith('productId='+f['last'])
  link.focus();page.keyboard.press('Enter')
  expect(page.get_by_role('heading',name='Last published trim',exact=True).first).to_be_visible(timeout=60000)
  assert f['last'] in page.url and 'product-detail' in page.url,page.url
  print('PASS public store preview, exact priced pack, confirmed MOQ, separate supplier catalog and last real PDP',width,'BN' if bn else 'EN',flush=True)
  ctx.close()
 b.close()
