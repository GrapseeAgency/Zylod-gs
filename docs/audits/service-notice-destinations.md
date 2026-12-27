# Exact existing sample and inspection notice destinations

## Observed prior behavior

Actual local sample request/shipment and inspection request/schedule notices used the established order-type notification rail with `relatedId` equal to a service request ID. The existing order-notification navigation treated that value as a parent order ID. Actual resulting buyer order-detail requests using a sample or inspection ID returned 404, while their real service histories existed and the actual parent order detail returned 200.

## Compatible typed destination

Existing service notices keep the same type, recipient, title, body, related ID, preferences, read/mark behavior and number of notices. New actual service notices additionally record nullable `relatedServiceKind` (sample or inspection), with `relatedServiceOrderId` set to the actual inspection parent reference. No new notice, real booking, dispatch or provider action is introduced.

Existing notification list/detail responses and new live notification payload project additive `serviceTarget`:

- `{ kind: "sample", id, evidence: "recorded" }` for the actual sample, or
- `{ kind: "inspection", id, orderId, evidence: "recorded" }` for the actual inspection and its parent.

The existing order/payment/shipment/quote target fields remain untouched. For earlier untyped order-type notifications, an actual unique stored sample/inspection ID, corroborated by the existing notice recipient's participant/admin scope and without a competing actual order reference, can yield `evidence: "legacy_exact_reference"`. No title or prose guessing, ambiguous/missing reference invention or historical row rewrite occurs. Unknown evidence remains null.

This enables existing service history views to target real sample/inspection references, and the buyer inspection view to open its actual parent order rather than the service ID. UI consumption is coordinated separately.

## Executed evidence

Standalone `scripts/qa/service-notice-destination-smoke.mjs` ran actual previous/current local service, notification and order handlers.

- Prior **2/2**: existing buyer order-detail target from actual sample and inspection notices returned 404; proper existing service/parent records present.
- Current **8/8**: exact typed sample and inspection notice destinations; actual original notice cardinality unchanged; notification detail same destination and existing read handling; actual existing order/payment refs unchanged; ordinary later sample receipt and inspection failed record retain typed targets; authentic previous-handler untyped notices resolve only through actual existing record references, no write; unknown legacy stays unknown; unchanged commerce.
- Additive migration on copied prior fixture: exactly two nullable notice columns; all 140 old tables and 39 old rows identical, prior fields remain null. Prisma validation/generation passed.
- Regression: sample lifecycle **10/10**, inspection lifecycle **12/12** (two independent processes), RFQ own-outcome notices **6/6**; scoped TypeScript, ESLint, syntax and diff checks passed.

No physical dispatch, actual inspector/provider booking, external notice or real funds involved. Standalone local evidence, not a new combined-runner addition.
