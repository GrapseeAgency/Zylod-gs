# Exact original sample declared value

The existing supplier shipment action accepts an optional nonnegative BDT value, up to two meaningful decimal places and the existing 100,000 cap. It records a declared value, not a payment. The prior handler validated the Number produced by JSON.parse, losing the submitted numeric token: an actual `1.23000000000000001` was recorded as 1.23, and an actual positive `1e-400` underflowed to an explicit zero declaration. Both proceeded to record the sample's shipment in the disposable fixture.

The existing raw purchase input reader now also retains the submitted `samplePrice` token for the sample status handler. Unsupported meaningful precision is rejected before any lifecycle transaction; exact numeric inputs remain numeric, with no change to the existing schema, inclusive value cap, optional omission, historical value evidence, seller/buyer actions or finance semantics. Exact insignificant trailing zeros and equivalent valid exponent notation retain their actual value. A true explicit zero remains distinct from omitted and historical unknown evidence.

## Executed evidence

Standalone `scripts/qa/sample-value-precision-smoke.mjs` used actual previous/current route handlers and disposable isolated loopback SQLite fixtures.

- Prior **2/2**: actual hidden excess precision and positive underflow both produced recorded declared values and a synthetic shipment status.
- Current **7/7**: meaningful extra digits, underflow (positive and negative), over-cap precision and ordinary third decimal fail before any state/audit/notice/stock/finance changes; actual exact trailing-zero/exponent values, explicit zero, omission and inclusive cap remain supported, with actual declaration evidence and no order/payment/stock changes.
- Regression: sample value evidence **6/6** including actual previous legacy handlers; existing exact checkout quantity **14/14**, including two real pre-change receipt recoveries. Scoped TypeScript, ESLint, script syntax and diff checks passed.

No physical dispatch, communications outside the isolated fixture, live orders or real funds were involved. These are standalone local smoke results; no combined-runner addition is claimed.
