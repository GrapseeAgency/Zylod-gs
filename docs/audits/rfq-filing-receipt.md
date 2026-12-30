# Recover a quote request without issuing it twice

A repeated POST after a lost response previously published two separate sourcing requests. This was reproduced independently for the single/product-linked request, the supplier-specific catalog basket and the competitive sourcing basket.

POST /api/rfq now accepts an optional Idempotency-Key (16–100 letters, digits, hyphens or underscores). A new keyed filing atomically writes both the request and its buyer-scoped receipt. A retry returns 200 and the original filingReceipt (id, initial open status, createdAt); the response's data.status is the request's current status. Different submitted terms under the same key return 409 rfq_filing_changed. Original decimal digits, distinct JSON types and array order are preserved in the fingerprint; a reordered object or equivalent exact decimal spelling does not cause a conflict. A known filing whose request was subsequently removed cannot be recreated with that key. Replaying does not require a still-active listing or quote window.

No content deduplication or inferred receipt is applied to unkeyed legacy requests. Deliberately separate sourcing needs still use separate keys. This corrects transmission retries; it does not assert that a catalog pack was independently reviewed at initial filing.

Schema rollout: apply the additive rfqFilingReceipts table before deploying the new client and handler. A disposable historical upgrade preserved all 33 existing rows in 140 tables (including six previously issued RFQs), created no retrospective receipts, and passed foreign-key checks. The buyer account relation preserves account removal behavior.

Verification: scripts/qa/rfq-filing-receipt-smoke.mjs. Three baseline duplicate issuances; thirteen actual handler checks across all three modes, hidden decimal changes, archival lookup after closure and withdrawal, deliberate separate filings, removed records, and four simultaneous submissions across two isolated application processes. Those four returned one 201 and three 200s, one request and one receipt. No supplier quote, purchase, inventory, or financial record was created by filing.
