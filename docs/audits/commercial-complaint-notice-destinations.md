# Existing commercial complaint notice destinations

An actual order-linked commercial complaint filed for a selected shipment previously generated system notices whose generic support-thread destination did not exist. In the actual disposable buyer/admin journey, the generic support detail returned 404 while the established complaint detail returned 200. In the actual supplier journey, generic seller-support detail returned 404 while the established own parent order detail contained the recorded selected shipment.

For existing order-linked `order_issue`, `product_quality` and `delivery` complaint notices, two nullable fields record the original exact complaint target kind and (only for an explicitly selected shipment destination) its actual parent order. Existing notice type, recipient, title, message, raw related ID, shipment reference, preferences, count, mark-read and best-effort semantics are unchanged. No notices are added.

The existing notification list and detail APIs, and new live persisted notification payload, add:

- `complaintTarget:{kind:'complaint',id,evidence:'recorded'}` for the actual buyer/admin complaint.
- `complaintTarget:{kind:'shipment',orderId,shipmentId,evidence:'recorded'}` for the selected supplier's actual order shipment.
- `complaintTarget:{kind:'notice_only',evidence:'recorded'}` where no exact supplier shipment destination was chosen. Do not select an arbitrary shipment for a parent-level complaint or offer a supplier complaint-detail link.

Authentic older generic notices can recover `evidence:'legacy_exact_reference'` only from a real matching commercial complaint and the existing recorded context, without competing actual references. Exact supplier shipment linkage requires corroborating stored shipment identity, parent and existing supplier relationship. A known complaint notification without supported shipment destination remains notice-only. No guessing from title or narrative. Missing or ambiguous references remain unknown. No new private narrative, evidence, remedy or transfer details are exposed in the typed target; previous notice content is unchanged.

## Executed standalone evidence

Actual loopback handlers on fresh disposable SQLite, synthetic ordinary two-shipment order, actual filing, review-only resolution, withdrawal and existing notification list/detail:

- Prior handler: **2/2** reproduced generic wrong support paths with the real complaint and shipment destination available.
- Current: **8/8**, including exact buyer/admin and seller destinations, original five selected complaint notices, same list/detail and existing mark-read, parent-only filing/withdrawal notice-only, unchanged ordinary support, actual previous-handler generic notices and read-only recovery, no commerce change.
- Additive migration against a copied actual previous-handler fixture: only two nullable columns added, **all 140 old tables and 43 old rows unchanged**, no inferred historical targets. Prisma validate/generate passed.
- Actual regressions: service destinations **8/8** and RFQ revision destinations **8/8**, both including authentic previous handlers; commercial complaint filing **8/8** (independent processes). Scoped TypeScript, lint, script syntax and diff pass.

No live contact, complaint evidence upload, new remedy, refund/payment mutation, security testing, deployment or shipping action. Standalone test `scripts/qa/commercial-complaint-notice-smoke.mjs`; no assertion that it is part of the broad launch runner.
