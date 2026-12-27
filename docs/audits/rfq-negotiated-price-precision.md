# Exact original orderable quote unit price

## Observed prior behavior

The existing orderable explicit SKU and basket quote writers have an established positive, two-decimal negotiated-price grid. JavaScript JSON number conversion occurred before that check. Actual raw submissions such as `1.23000000000000001` could become 1.23 and be recorded as a different agreed price. This was reproduced for an explicit single SKU, a revision of an existing complete catalog basket, and a complete sourcing basket.

## Compatible fix

The shared raw purchase input reader retains original top-level and per-line RFQ `pricePerUnit` tokens. For explicit orderable SKU and basket quote writes only, their mathematical decimal identity must match the value to be recorded and the established two-decimal grid. Insignificant trailing zeros and equivalent valid exponent notation remain valid. Existing per-line representable-cent and whole-basket arithmetic, stock eligibility, revision, award and order conversion validation stay in place. No new price cap or target price policy is introduced; inquiry-only prices retain their established advisory precision. Earlier persisted quotes and their audit snapshots are not changed or invalidated.

Invalid terms return 400 before any quote or revision is recorded. No request status, existing quote, stock, audit/notice, order or payment record is changed.

## Executed evidence

Standalone `scripts/qa/rfq-negotiated-price-precision-smoke.mjs` used actual previous/current route handlers on disposable loopback SQLite.

- Prior **3/3**: actual explicit SKU, catalog basket revision and sourcing basket accepted hidden meaningful precision and stored a different rounded price.
- Current **9/9**: all three reject the raw unsupported price without a changed request, quote/audit/notice/inventory/order/payment; ordinary third decimal fails, exact trailing-zero/exponent prices remain accepted, existing advisory 1.2345 price remains unchanged, actual original and later valid complete submitted histories preserved. Authentic prior-handler recorded price remains unchanged and can still be explicitly awarded by the buyer at the persisted revision.
- Regression: actual RFQ offer **23/23**, catalog basket **13/13**, competitive sourcing **15/15**, including existing actual exact awards, single/whole conversion, stock conservation and legacy inquiry behavior. Scoped TypeScript, ESLint, script syntax and diff checks passed.

Only disposable local fixtures were used, no real commerce or external communications. These are standalone local smoke results, not a combined-runner addition.
