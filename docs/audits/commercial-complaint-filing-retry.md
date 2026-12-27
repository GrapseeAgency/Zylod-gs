# Order-linked commercial complaint filing recovery

The existing complaint review and remedy workflow is unchanged. On a disposable SQLite database, two actual buyer API processes receiving the same explicit filing key previously produced two separate complaints and repeated existing filing notices for the actual selected shipment. After actual administrator review-only resolution, resending the original request created another open complaint. Both prior-handler checks reproduced.

## Supported contract

For existing order-linked `order_issue`, `product_quality` and `delivery` complaint filings, an optional `Idempotency-Key` of 16–100 letters, digits, underscores or hyphens binds the original validated category, title, description, orderId and optional subOrderId. Use the same key to recover an uncertain filing, and a new key for a deliberately new filing. Unkeyed filings and the other existing categories keep their previous behavior.

A new explicit filing returns HTTP 201. Exact recovery returns HTTP 200, the actual complaint's current `data` including recorded remedy, and the same immutable `filingReceipt` (id, original orderId/subOrderId, category, original open status and creation timestamp). `replayed` distinguishes recovery. Changed intent on the same key returns 409 with `existingComplaintId`; the original complaint remains unchanged. No earlier unkeyed filing is inferred from matching narrative.

The complaint row and filing receipt audit are atomic. The existing post-commit best-effort filing notices retain their recipients and semantics; recovery does not resend them. This does not claim guaranteed notice delivery or change administrative review, financial settlement, eligibility, remedy or fulfillment policy.

## Verification

Standalone `scripts/qa/commercial-complaint-retry-smoke.mjs`, using the actual loopback Next handlers and two processes sharing a freshly isolated SQLite fixture:

- Prior handler: 2 reproduced checks (same-key duplicated rows/notices; terminal recovery creates a third open complaint).
- Current handler: 8 passed checks (concurrent 201/200 recovery, original exact filing receipt, one existing notice per actual reviewer/selected supplier, review-only terminal replay, changed actual sibling shipment conflict, receipt audit, deliberate new/unkeyed filing, unchanged commerce).
- Actual ordinary synthetic two-shipment order and actual administrator review-only resolution were used. Orders, shipments, lines, products, payments, refunds and outbound transfer records were unchanged throughout complaint filing/recovery/review.
- Scoped TypeScript and lint checks, script syntax and diff whitespace checks passed.

No live evidence, external messages, transfer, real order or deployment. No new schema or moderation policy. This standalone fixture is not asserted to be part of the broad launch runner.
