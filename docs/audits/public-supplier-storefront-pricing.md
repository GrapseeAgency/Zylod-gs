# Public supplier catalog: price at minimum and browse-all

**Observed regression.** In Chromium, the two public supplier entry points both showed a 12-piece bundle as "2 pcs". The storefront quoted ৳74.5 per piece and supplier-products quoted ৳74.50. At the buyer's minimum of two bundles, the actual finite tier was ৳70.25 per bundle. The storefront also advertised 32 products (including two not published), displayed 24 under "All products", and offered no route to the six remaining published listings.

**Corrected and exercised.** The preview and full supplier catalog use the same price-at-minimum projection as catalog search. It requires a valid recorded selling unit, exact MOQ, BDT price, applicable tier and enough stock in *one* eligible option. The preview count is scoped to active, approved products, with an explicit route to the rest of that supplier's listings. Listings are keyboard-operable links to their actual PDPs.

On a disposable database, the shipped pages were opened in Chromium at 320/768 px (English) and 360/1440 px (Bangla). All four journeys checked:
- 2 bundles (12 pcs each), ৳70.25 per bundle; 8.25 kg, ৳4.50 per kg.
- Two options with four each do not quote a minimum of five. No BDT quote was shown for an imported USD listing or an unsupported historical 0.5 pack.
- 24 preview rows of 30 published (32 stored); keyboard activation opens the full supplier catalog, then the thirtieth product's actual PDP. No horizontal document overflow on the preview or full catalog.

Reproduction: initialize a fresh disposable SQLite database at /tmp/zylod-storefront-terms-*.sqlite, set ZYLOD_QA_DISPOSABLE_DB=1, run scripts/qa/storefront-browser-fixture.mjs with Bun, serve the actual Next app against that same database, then run scripts/qa/supplier-storefront-terms-browser.py with the fixture JSON path. QA_BASE must be a loopback origin. Optional live FX/socket calls and all external browser requests were blocked. No orders, awards, quotes, payments, or production records were created. This is browser evidence for these routes, not a full release certification.
