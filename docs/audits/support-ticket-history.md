# Support ticket history: exact references and stable continuation

## Ordinary baseline

An actual old filed supplier fulfillment ticket disappeared from both the normal seller's history and the administrative seller registry once there were more than 100 newer records. The existing list ignored an exact older ticket reference. The actual detail route still read the original thread. The buyer list returned the complete legacy registry but did not apply an explicit requested limit/reference.

## Compatible list contract

- `GET /api/supplier/support`: retains default recent 100 tickets and existing seller/admin row shape, including real message count, last message and the existing admin filer projection. Supports `limit` (1–100), `page`, `cursor`, exact `ticketId`, and the existing literal stored `status` filter.
- `GET /api/support/tickets`: retains the complete original no-option buyer/admin list and row shape. Explicit `limit`, `page`, `cursor`, `ticketId`, `status` or exact `relatedOrderId` enables a bounded list (default size 30, maximum 100). The latter reference matches the actual stored order link, not a current guess.
- Bounded responses add top-level `pagination: { page, limit, total, totalPages, hasMore, nextCursor }` and `countsByStatus`. Counts describe the existing caller registry before reference/status filtering, not just the displayed page. The filtered total is the total for that exact selection. Missing statuses have zero matching rows. No new status or transition is introduced.
- Actual IDs and timestamps determine a stable descending order. Continuation uses the last real selected record rather than current numeric offsets, so a newer filing between pages cannot displace older records. The existing individual ticket route and all ticket message/write/reply routes remain unchanged.

## Executed evidence

Standalone `scripts/qa/support-ticket-archive-smoke.mjs` ran actual route handlers on isolated loopback SQLite fixtures. An original old ticket was actually filed on each existing rail, then disposable historical volume established realistic old references and tied timestamps.

- Prior route baseline **2/2**: both seller registries capped 100 and ignored old exact references; buyer retained all 38 rows and ignored explicit requested bounds.
- Current **8/8**: seller 106, admin seller 110 and buyer 38 complete exact registries; preserved legacy defaults; exact older ticket and actual buyer order link; current actual status/message/filer projections; literal status and global counts; all older references loaded exactly once; real newer filing before a cursor does not displace the original sequence; archive reads preserved the actual tickets, audits, messages and all fixture commerce records.
- Regression: support filing retry **6/6**, buyer RFQ history **12/12**; scoped TypeScript, ESLint, script syntax and diff checks passed.

No live marketplace data, dispatch, funds or actual external support communications were used. These are standalone local smoke results; no additional combined-runner coverage is claimed.
