# Ordinary support ticket filing: exact optional retry

## Existing behavior and observed defect

The existing buyer order-issue form and supplier fulfillment-support form create actual open support tickets. Before this change, each ignored a supplied retry key. Two simultaneous identical ordinary submissions on independent local API processes created two buyer tickets attached to the same actual order, and two supplier tickets with two creation audits.

## Contract

Both existing filing routes accept an optional `Idempotency-Key` (16–100 ASCII letters, digits, underscores or hyphens). A newly filed keyed ticket returns HTTP 201:

```
{ success: true, data: <current ticket>, replayed: false,
  filingReceipt: { id, category, priority, status: "open", createdAt,
                   relatedOrderId? } }
```

An exact retry returns HTTP 200, the same actual ticket, `replayed: true` and its immutable original acknowledgment. Later actual status can differ from the original open receipt. Normalized request comparison includes category, subject, description and priority plus the original related order (buyer) or supplier profile (supplier). Reusing that key for changed intent is HTTP 409 with the existing ticket reference. For an ambiguous network failure, retain the original request and key; a deliberate new ticket should have a new key. A transient busy response is HTTP 503 with Retry-After. Omitted keys retain distinct original filing behavior.

There is no new support policy, external dispatch, report action, payment or order operation. The existing seller creation audit now commits with its ticket. Keyed buyer and seller filings store an acknowledgment and a request digest in the same transaction as creation; no additional raw private subject or description is copied into the audit. History without a recorded key is not guessed from content. The current ticket is still the source of current status.

## Executed evidence

The standalone `scripts/qa/support-ticket-retry-smoke.mjs` was executed against disposable loopback SQLite fixtures and actual route handlers on two independent API processes.

- Prior handlers: **2/2** ordinary duplicate reproductions (buyer/seller both 201/201; two actual rows, duplicate supplier creation audits).
- Current handlers: **6/6** checks passed, including concurrent 201/200 on both routes, one stored ticket and one corresponding receipt, changed-intent 409 with actual reference, real local administrative resolution followed by exact replay without reopening, separate unkeyed/new-key same-content filing, and no order/stock/payment/refund changes or ticket-message rows. The actual prior unpaid order's existing pending payment record was compared unchanged rather than treating an existing record as a payment.
- Scoped TypeScript, ESLint, script syntax and diff checks passed.

No live users, external communication, production checkout or funds were involved. This is a standalone local smoke fixture; no additional combined-runner coverage is claimed.
