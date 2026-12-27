# Exact current bulk-price calculator on the website

The product-context calculator reads the canonical `/api/products/{id}/bulk-pricing` quote. It does not choose a random product or silently choose a variant, infer a base-unit quantity for a bundle, round a fractional MOQ, invent a first-tier fallback, or display a dispatch date. The filed parent tier table is informational; only the exact server-applied tier is highlighted. A selected variant and current decimal quantity are required when applicable, and unavailable pricing or invalid quantities disable the cart addition. Actual per-line cart response shows the merged cart quantity and repriced merchandise amount; no order, reservation, payment or freight promise is made.

## Actual disposable browser proof

Rendered real website components with compiled CSS and genuine loopback API handlers over a copied SQLite fixture, with external requests blocked.

1. A missing product context rendered an honest empty state. A stale variant returned the catalog's actual not-found response and required an explicit clear/select action. A configurable synthetic kilogram product with exactly one variant required that variant to be chosen, and its fractional MOQ of **1.25** was preserved rather than floored.
2. The actual server quantity lookup showed BDT 125 at MOQ, BDT 150.75 for Bengali input ২.০১ within the finite BDT 75 tier, then BDT 301 for ৩.০১ in the gap outside that tier (base BDT 100). Invalid 1.234 quantity was blocked rather than rounded.
3. Actual successful cart addition persisted the chosen variant at quantity 3.01 kg, with BDT 301 goods amount. A separate actual 50-piece bundle listing displayed a purchasing unit of one bundle of 50 pieces, no fabricated dispatch date, and added exactly five bundles with BDT 500 goods amount. Before/after checks of all orders, payments, product and variant stock confirmed no new order/payment/stock changes.
4. Both actual calculator paths reflowed at 320, 360, 768 and 1440 CSS pixel viewports without document horizontal overflow. Scoped semantic TypeScript, actual browser bundle and browser suite all exited successfully.

This is verified ordinary web behavior on a disposable fixture, not physical-device, production deployment, payment-provider or courier certification. Backend SKU/bulk-pricing and cart smoke tests remain authoritative for additional variants, eligibility, pricing and stock constraints.
