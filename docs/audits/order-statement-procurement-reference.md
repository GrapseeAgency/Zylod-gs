# Negotiated source reference on order statements

The authenticated detail endpoints `/api/orders/{id}/invoice`, `/api/orders/{id}/receipt`, and `/api/orders/{id}/invoices`'s `currentInvoice` add `procurementReference`. Existing buyer/supplier document scope, totals, order-time item snapshots and payment/tax labels do not change.

* An ordinary order has a null reference. No signed purchase order, invoice, tax identifier or negotiated quote is invented.
* `{evidence:"verified_at_conversion",rfqId,quoteId,quoteRevision,convertedAt}` identifies the single-supplier award that actually generated this order. The quote/revision and timestamp are corroborated by the conversion event and exact order items, not today's catalog. This does not certify dispatch, payment or tax status.
* `{evidence:"request_link_only",rfqId,quoteId:null,quoteRevision:null,convertedAt:null}` is a historical RFQ link without adequate evidence of the exact awarded terms. Display only the request link; do not infer a quote/revision or timestamp.

The printable reference deliberately excludes supplier messages, competing offers, special negotiation terms and other RFQ content. No new PDF, financial row, pricing rule or tax document is issued. Existing list/history summaries are unchanged; the reference belongs on the individual order document. The standalone `scripts/qa/procurement-statement-smoke.mjs` runs only on a disposable loopback marketplace; it is not registered in the general launch runner.
