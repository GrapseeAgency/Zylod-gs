# Exact existing private RFQ revision notice destinations

## Observed prior behavior

Ordinary actual buyer revision-request, supplier decline and supplier complete revised-sheet notices carried type system and the actual RFQ ID only. The existing generic support notification navigation used this value as a ticket ID. Actual seller/buyer support-detail requests for it returned 404, while the corresponding real own RFQ and private revision request were present and readable.

## Compatible destination evidence

The existing three revision notices keep the same recipients, titles, bodies, types, related RFQ IDs and count. New actual notifications record the real involved quote ID/revision in existing quote reference fields, plus the exact revision request ID and event (requested, declined, revised) in two nullable new columns. Revised-sheet notices record the actual new response quote revision; request/decline record the original reviewed revision. The separate actual RFQ outcome decision fields and projection are untouched.

Notification list/detail expose additive `rfqRevisionTarget`:

- `{ rfqId, quoteId, revision, revisionRequestId, event, evidence: "recorded" }` for a typed actual original notice, with no target amount or private note content.
- `{ rfqId, evidence: "legacy_exact_request" }` for a prior untyped notice supported by a unique actual existing participant RFQ reference and associated private revision evidence (screened against alternate actual record references). An earlier exact historical quote/event/revision is not guessed.

Missing or ambiguous evidence stays null. Neither legacy reads nor new routing rewrite notifications, create notices, alter a decision or affect commerce. Existing mark-read behavior and other notification rails stay unchanged. Coordinated UI consumption is separate.

## Executed evidence

Standalone `scripts/qa/rfq-revision-notice-destination-smoke.mjs` ran real previous/current private revision, notification, RFQ and support handlers in isolated loopback SQLite.

- Prior **2/2**: actual seller requested and buyer declined/revised current system notices produced wrong support-ticket targets while actual own RFQ detail worked.
- Current **8/8**: exact original requested/declined/revised event and quote/request/revision identifiers, distinct later reviewed request, original recipient/count and private-term omission, detail and existing mark-read semantics, separate real existing RFQ outcome and actual unrelated support notice, authentic previous untyped participant RFQ request resolved without guessing revision, unknown legacy stays unknown, no financial/stock/order changes.
- Prisma validation/generation and copied additive migration: exactly two nullable columns on notifications, all 140 old tables and 40 stored old rows identical.
- Regression: actual revision request **12/12**, existing RFQ outcome notices **6/6**, existing service notice destinations **8/8**, including authentic prior service notice evidence. Scoped TypeScript, ESLint, syntax and diff checks passed.

No external messages, production orders, real payments or provider bookings used. Standalone local smoke evidence; no combined-runner addition claimed.
