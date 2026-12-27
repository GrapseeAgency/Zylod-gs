# Exact original non-binding RFQ revision target price

The existing buyer's private whole-basket revision request has an explicit positive two-decimal per-line target grid. The prior handler validated the Number after JSON parsing: a raw target `12.34000000000000001` actually filed a different target of 12.34 against the reviewed quote. This conflicted with the exact target contract even though the requested target was non-binding.

The shared raw input reader now retains each actual `targets[].targetPricePerUnit` token. The existing grid check additionally verifies its mathematical decimal identity before creating a revision request. Meaningful excess precision returns 400 before request/quote/notification/audit/inventory/order/payment changes. Genuine equivalent decimal trailing zeros and exponents, exact pending request retry, optional note-only requests and prior recorded historical targets remain compatible. No generic advisory target price policy, negotiation, award, stock, finance or supplier-offer pricing behavior is changed.

## Executed evidence

Standalone `scripts/qa/rfq-revision-target-precision-smoke.mjs` used actual prior/current handlers and disposable loopback catalog and RFQ fixtures.

- Prior **1/1**: actual meaningful raw target was rounded and stored at the actual reviewed basket revision.
- Current **8/8**: hidden/ordinary third decimal rejected unchanged before submission; exact trailing-zero/exponent target and pending retry preserve amount, unit, pack, quantity and original supplier quote; invalid precision is not mistaken for an exact retry after a valid request; real existing supplier decline and explicit unchanged quote award work; note-only remains valid; authentic previous-handler target remains visible as actually recorded; no inventory/order/payment/escrow changes.
- Regression: existing actual revision request lifecycle **12/12** and exact negotiated price **9/9** including authentic prior historical quote award. Scoped TypeScript, ESLint, syntax and diff checks passed.

No live purchase, payment, external communication or provider action was involved. Standalone local evidence, not new combined-runner coverage.
