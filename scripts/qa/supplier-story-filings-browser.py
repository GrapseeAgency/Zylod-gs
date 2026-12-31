"""Test the signed-in Company Story preview against the buyer-visible filings API."""
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

base = os.environ.get('QA_BASE', '')
path = Path(sys.argv[1]).resolve()
if (not re.fullmatch(r'http://127\.0\.0\.1:\d+', base)
        or os.environ.get('ZYLOD_QA_DISPOSABLE_DB') != '1'
        or path.parent.parent != Path('/tmp')
        or not path.parent.name.startswith('zylod-storefront-browser-')):
    raise ValueError('Dedicated loopback storefront fixture required')
fixture = json.loads(path.read_text())
assert fixture.get('storyFilings') is True

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BINARY'))
    for width, seller_index, lang in [(320, 0, 'bn'), (360, 1, 'en'), (768, 1, 'bn'), (1440, 0, 'en')]:
        seller = fixture['sellers'][seller_index]
        with browser.new_context(viewport={'width': width, 'height': 840}) as ctx:
            ctx.route('**/*', lambda r: r.continue_() if urlsplit(r.request.url).netloc == urlsplit(base).netloc
                      and urlsplit(r.request.url).path != '/api/currency/rates' and 'XTransformPort=' not in r.request.url else r.abort())
            ctx.add_cookies([{'url': base, 'name': 'auth-token', 'value': seller['token']}])
            me = ctx.request.get(base + '/api/profile/me').json()['data']
            shop = ctx.request.get(base + '/api/supplier/storefront').json()['data']
            assert me['id'] != shop['id'] == seller['id']
            assert ctx.request.patch(base + '/api/profile/language', data={'language': lang}).ok
            login = {'version': 0, 'state': {'isAuthenticated': True, 'token': seller['token'],
                                            'user': {'id': me['id'], 'userType': 'supplier'}}}
            ctx.add_init_script('localStorage.setItem("b2b-auth-storage",' + json.dumps(json.dumps(login)) + ')')
            page = ctx.new_page()
            page.set_default_timeout(80000)
            reads = []
            def intercept(route):
                reads.append(urlsplit(route.request.url).path)
                if len(reads) == 1:
                    route.fulfill(status=503, content_type='application/json', body='{}')
                else:
                    route.continue_()
            page.route('**/certificate-window?*', intercept)
            page.goto(base + '/?page=store-story-about', wait_until='domcontentloaded', timeout=180000)
            archive = page.locator('section[aria-label]').filter(has=page.locator('#store-filing-search'))
            warning = archive.get_by_role('alert')
            expect(warning).to_be_visible()
            warning.get_by_role('button').click()
            expected_route = '/api/suppliers/' + shop['id'] + '/certificate-window'
            expect(archive.get_by_role('status')).to_contain_text(re.compile('[০১01]'))
            rows = archive.get_by_role('listitem')
            expect(rows).to_have_count(1 if seller_index == 0 else 0)
            if seller_index == 0:
                expect(rows.first).to_contain_text('Fixture cotton filing')
                assert fixture['first'] in rows.first.get_by_role('link').get_attribute('href')
            expect(archive).not_to_contain_text('Unpublished fixture filing')
            expect(page.get_by_text('Verified product certifications', exact=False)).to_have_count(0)
            assert len(reads) >= 2 and set(reads) == {expected_route}
            print(f'PASS {width} {lang}: correct supplier profile, real visible records, interrupted read and retry')
    browser.close()
