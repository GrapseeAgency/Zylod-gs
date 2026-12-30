# Sample filing: terms reviewed by the buyer

A supplier can rename a variant, change the pack or add options between buyer review and submission. Reusing the same product/variant identifiers alone does not prove the buyer saw the terms recorded by the filing.

POST /api/samples accepts an optional expectedItem in the same shape as the recorded sample item. On a first filing the transaction compares the current listing, supplier, original SKU, option identity, selection type, and purchase unit/pack before writing. A change returns 409 (sample_item_changed); the buyer can refresh and explicitly review. Meaningful extra decimal digits are not rounded into agreement. Historical and older unguarded requests remain readable. The stored snapshot is taken from the listing, not from the buyer.

A keyed retry recovers only the original payload's receipt before consulting current terms. An old client attempt without an expectedItem may be retried with recoverOnly: true and its original key and payload. Without an existing matching receipt the server will not create a request (409 sample_receipt_not_found). This is sample coordination, not a reservation or payment.

Verification: scripts/qa/sample-reviewed-item-smoke.mjs, in default and QA_SAMPLE_RECOVERY=1 modes, with QA_SAMPLE_BASELINE=1 for the former behavior. The disposable loopback cases cover stale SKU/pack, raw precision, receipt replay after relabel and withdrawal, a legacy retry without a receipt, listing-level selection, and absence of stock, order, payment and stale-filing notice side effects.
