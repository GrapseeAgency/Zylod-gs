# RFQ: historical supplier submissions (read only)

`GET /api/rfq/{rfqId}/quotes/{quoteId}/history` returns one supplier's own quote history to the RFQ buyer or that quote's supplier. Both receive the same sheet history; suppliers never receive a comparison with competitors. This is **not** the separate history of non-binding buyer requests at `…/revision-request`, or a way to accept an obsolete sheet.

`data` contains `rfqId,quoteId,supplierId,currentRevision,currentStatus,originRevision,history,nextBeforeRevision`. The persisted decision is separate from historically submitted terms. Each entry includes `revision,evidence,submittedAt,capturedAt,terms`:

* `submission`: a matching supplier's persisted submission snapshot, with the event's submission time. The creation time of the mutable quote row is **not** a revision timestamp.
* `preceding_snapshot`: the next actual submitted revision recorded this prior sheet as its before-image. `submittedAt` is null; `capturedAt` is when it was recorded, **not** when it was originally submitted.
* `not_recorded`: no supported submission evidence remains; `inconsistent`: sources disagree or cannot be distinguished safely. Both omit terms and dates. A missing origin is `originRevision:null`; no revision zero is invented for an explicit sheet with unknown origin. A genuinely recorded legacy revision zero can be returned.

When supported, terms include `id,rfqId,supplierId,revision,offerMode,pricePerUnit,totalPrice,deliveryDays,message,offer,lines`. A whole basket has individual persisted SKU/variant/pack/quantity/unit-price/line totals and no universal unit price. An explicit single-SKU offer carries `offer`; an inquiry or legacy scalar quote does not become a catalog SKU. Terms are never recomputed from today's catalog, buyer counterproposal, or a payment record. No internal audit metadata is exposed.

The newest page covers up to 20 revision numbers. When `nextBeforeRevision` is non-null, request `?beforeRevision=<value>` for older revisions. IDs always remain scoped to the original quote and its participants. Acceptance still uses the current exact revision and the ordinary RFQ write contract.

`scripts/qa/rfq-quote-history-smoke.mjs` exercises normal buyer/supplier submissions, actual revision and award, unchanged receipt history after catalog edits, and explicitly synthetic historical retention/import cases.
