# Optional exact existing shipment context for seller order support

## Actual supported starting point

The existing seller order history is an exact shipment picker. Its row `id` identifies the selected real sub-order, and `orderId` and `orderNumber` describe the actual parent. This was verified on a disposable real split-parent order and a second real direct order, both unpaid and pending. The prior seller order-category support form stored text only even if an explicit shipment selection was supplied; changing that intended selection under the same retry key still returned the unlinked text-only request.

## Compatible contract

Existing `POST /api/supplier/support` accepts an optional selected `relatedShipmentId` for the existing `orders` category only. Select the actual shipment from the established own seller order archive. Its actual parent ID and order number are derived server-side at filing. No parent choice is inferred from a subject, description, item, buyer or a similar shipment.

The ticket permanently stores nullable `relatedShipmentId`, `relatedOrderId`, and `relatedOrderNumber` plain historical references; the same fields appear in seller/admin list and detail response rows. The exact existing list also accepts optional `relatedShipmentId` or `relatedOrderId` filters. They are precise recorded correlations, not a current order, shipment, payment or dispatch status projection. The user's selected existing shipment need not be paid or fulfilled; no new order eligibility policy is added.

Existing keyed filing behavior binds the explicitly selected shipment and includes the three references in an actual linked original receipt. Exact retry returns the same ticket and actual immutable context; changing the chosen shipment under the same key returns 409 with the existing ticket ID. Older unlinked keyed filings retain their exact normalized hash and original receipt; text-only remains valid and missing historical context is null. A deliberately new valid order-linked ticket remains distinct.

The additive schema adds exactly three nullable reference columns and two lookup indexes to the existing seller support model; no new commerce relations, cascade or mutation are introduced. The existing creation audit records the actual selected reference with the ticket.

## Executed evidence

Standalone `scripts/qa/seller-support-shipment-context-smoke.mjs` ran actual previous/current handlers with disposable local multi-supplier and single-shipment orders.

- Prior **2/2**: real exact owner picker returned a split shipment/parent but optional filing selection was ignored, and changed intended shipment under the same ticket key replayed the unlinked text.
- Current **8/8**: actual own selected unpaid split shipment and derived parent; exact linked replay and changed own shipment conflict; actual parent reference on the existing seller/admin ticket list/detail and exact lookup; real local admin resolution and original linked receipt replay; deliberate new linked ticket; valid text-only, no prose inference; authentic earlier unlinked-key replay and changed intent conflict; actual audit evidence and no changes to orders, fulfillment, stock, payments or refunds.
- Additive migration on a copied prior fixture: exactly three nullable columns and two indexes on seller support; all 140 old tables and 43 stored old rows identical, new fields null. Prisma validation/generation passed.
- Regression: existing support filing **6/6**, support ticket archive **8/8** and conversation history **7/7**, scoped TypeScript, ESLint, syntax and diff checks.

No real marketplace purchase, payment, support contact, or physical dispatch occurred. These are standalone local smoke results; no new combined-runner coverage is claimed.
