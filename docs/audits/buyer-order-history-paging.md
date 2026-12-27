# Explicit compact buyer history pages without truncating legacy clients

The primary buyer web history, profile and order-reference selection use
`GET /api/orders/my-orders` (not the separate order checkout/list route).
In a disposable actual local buyer fixture with 37 orders, the previous
handler ignored the explicit `limit=20` and `limit=10` already requested
by the profile and support/report selectors, returning all 37 without
continuation. It also had historical address drift, addressed in the separate
immutable address projection slice. No live account, supplier or provider was
involved.

The existing compact response `{success,data,total}` keeps its original
snake_case order rows, actual shipment-state derivation, displayed supplier
names and original address evidence. **Without a requested limit, page or
cursor**, existing legacy/native callers still receive their whole matching
history, not a new silent cap. Explicit pagination requests now honor
`limit=1..100` (default 20 for page/cursor), numbered `page` and stable
`cursor`, with additive top-level
`pagination={page,limit,total,totalPages,hasMore,nextCursor}`. The existing
`total` remains the actual number of all matching rows, not the page count.

Existing status and search behavior is retained. Paged status selection mirrors
the canonical parent shipment derivation (including independently fulfilled
shipments, partial, returned, and the existing processing alias). `search`
is backward-compatible; `q` is an alias. Actual parent order ID and literal
order number/visible supplier name search are supported before page hydration.
Supplier-name lookup preserves Unicode case matching using the already
displayed names from the buyer's actual order references. Explicit
`orderId=<id>&limit=1` resolves an actual previously selected order for a
picker. Existing no-limit history remains available. Ordering is
`placedAt DESC,id DESC`; continuation is anchored to the same selection,
so later new orders do not displace older pages.

The web ordering history/profile/support/report consumers must preserve
older-order accessibility using search and continuation when explicitly
requesting a bounded page; this API change is coordinated with those
consumers instead of silently truncating their existing selections.
No native consumer or financial action is changed.

`scripts/qa/buyer-order-history-smoke.mjs` verified corrected actual handlers
on fresh explicitly marked disposable SQLite with a real local direct order,
36 intentionally synthetic historical cardinality records, and distinct mixed
shipment-status patterns. **9/9** assertions: explicit 20/10 and all-history
legacy, actual old exact order ID/ref and Unicode supplier-name lookup, status
parity for all nine common canonical/processing cases, stable equal-timestamp
numbered/keyset, insertion ahead of anchor, full continuation to original order,
honest empty selections, recorded original address and legacy evidence, and
unchanged actual original commercial/address snapshots. Previous actual
handler reproduced the ignored limit alongside two address-history cases.
Scoped TypeScript, ESLint, and existing original compact address smoke (3/3)
also passed. This is standalone ordinary workflow QA, not a general launch
runner integration assertion.
