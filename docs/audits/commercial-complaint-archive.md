# Commercial complaint history: actual older references and continuation

Previously the actual buyer complaint list stopped at 100 and the actual admin list at the requested maximum 200. An older actual order-linked resolved complaint was absent from both and passing its exact complaintId did not select it. The former handlers reproduced both failures on a 206-row synthetic disposable history.

The existing buyer `GET /api/complaints` and administrator `GET /api/admin/complaints` retain their response data shape, literal status filters, default 100 and validated take limits (buyer 1–100, administrator 1–200). Both add top-level `pagination:{page,limit,total,totalPages,hasMore,nextCursor}`. Use optional exact `complaintId`, `orderId`, `subOrderId` and existing `status` together before paging. `page` provides numbered fallback; follow `nextCursor` with the same filters for stable newest-first continuation using recorded (createdAt,id). Older rows with tied timestamps remain distinct. The actual admin counts still describe the complete registry, not the page or current filters. Existing resolution/remedy and evidence metadata serialization is unchanged; evidence bytes, decisions, refunds and orders are not modified by viewing an archive.

## Standalone local proof

`scripts/qa/commercial-complaint-archive-smoke.mjs` uses actual buyer/admin handlers, two real synthetic listings, an actual local two-shipment order and actual local review-only complaint resolution. It models long historical volume with 205 ordinary recorded synthetic fixture rows on the same real synthetic order and exact shipment references, plus the oldest actual reviewed complaint. It files one actual deliberately new complaint between pages.

- Prior handler: 2/2 cap and ignored exact older reference reproduced.
- Current handler: 9/9 actual checks covering prior default sizes, exact oldest reference and recorded remedy, stable all-206 older buyer cursor with intervening newer actual filing, all-207 admin records, numbered fallback, exact parent/shipment filter and status combination, take validation and read-only persisted rows.
- All actual admin counts remain global. Current record and original shipment references are preserved, without inventing remedies or information about unrecorded evidence.
- Existing complaint retry: 8/8 actual independent process regression checks. Existing support ticket archive: 8/8; sample/inspection history: 9/9. Scoped TypeScript, lint and script syntax pass.

No live evidence, external contact, provider action, real commerce, decision/payment mutation from archive reads or deployment. No new permissions or commercial policy. This standalone fixture is not asserted to be integrated in the broad launch runner.
