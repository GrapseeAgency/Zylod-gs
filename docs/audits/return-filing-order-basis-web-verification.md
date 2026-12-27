# Buyer return filing and historical purchasing basis in order details

Buyer return filing preserves typed exact positive quantities instead of
rounding them on blur. It permits delivered lines on paid orders, does not add
unlike quantities into a misleading mixed-unit total, displays original
recorded purchasing basis when available, and clearly distinguishes a review
request from a refund/payment or collection booking. The retry key belongs
to the exact normalized selected lines/reasons/common note, scoped to the
buyer and order, with only key plus SHA-256 hash in tab storage.

Verified actual styled Chromium components and actual local handlers, using
separate copied synthetic SQLite fixtures and cookie-authenticated buyer/
supplier sessions. Non-loopback requests blocked.

- Buyer on a real synthetic paid/delivered 5 kg order with an earlier rejected
  claim selected the actual order line. Typed Bengali ১.২৩৪ stayed unchanged
  and blocked submission; exact ১.২৫ enabled it. A real local return POST
  committed (normal API 200), then the browser interceptor deliberately lost
  the response. Reload showed unresolved previous filing; re-entered exact
  reason, note and quantity, and received actual replay HTTP200 with the
  original request ID and same retry key. There was exactly one new claim,
  no duplicate; navigated to that exact return detail. Retry storage contained
  only key and body fingerprint. Order/payment/refund/wallet and stock rows
  unchanged. No real return or money transfer was made.
- Historical ordinary order whose original purchasing basis was two 25-piece
  bundles displayed the original bundle (25 pcs) in both buyer and supplier
  details even though today's listing was edited to a 50-piece pack. Actual
  line price ৳100.00 and recorded monetary totals showed exact BDT despite
  USD browsing preference.
- Actual negotiated two-SKU order showed separate bundle (24 pcs) and
  kg lines and exact ৳178.75 total. Ordinary mixed-supplier order displayed
  distinct original box/kg purchasing bases instead of a combined unit.
- In the disposable order fixture only, removed historical purchase-basis
  fields for one line to exercise missing evidence: both role views stated
  original purchasing unit not recorded; neither guessed today's 50-pack.
  No financial ledger changes.
- Actual buyer filing and buyer/seller ordinary order detail views each
  reflowed at 320, 360, 768 and 1440 CSS pixels, no horizontal document
  overflow in tested settled states. Both final browser phases exited zero.
  Scoped TypeScript and actual component/API adapter bundle checks passed.

Limitations: this is isolated local UI/handler evidence, not a production
refund or policy change, actual provider delivery/payment, physical-device
or cross-browser certification, nor full translation acceptance.
