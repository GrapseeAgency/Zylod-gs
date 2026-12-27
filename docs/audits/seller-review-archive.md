# Combined existing seller product-root/store review archive

The corrected own seller review queue already separated actual product
root ratings from store ratings and their whole-history global aggregates,
but its default recent 50 remained the only browsable view. In a disposable
fixture with an actual older delivered product review and distinct actual
store rating, plus explicitly separate synthetic newer history, the actual
older roots were absent from recent50. The prior handler ignored requested
page/limit/kind, returning the same recent50. Exact known references already
worked. Baseline2 reproduced the ordinary archive limitation.

The existing `GET /api/supplier/reviews` now retains default recent50,
exact `productId` and `reviewId`, actual product/store row shapes,
`listScope,displayedCount`, and distinct global own root product/store
averages/counts. It adds:
- `kind=all|product|store` (default all), `page`, `limit` (1–100,
  default50), `cursor`.
- Top-level `pagination={page,limit,total,totalPages,hasMore,nextCursor}`,
  matching the selected actual root/store records, not a fabricated or
  limited headline count. Exact references and kind/product selection are
  resolved before page hydration.
- Stable combined newest order by actual `createdAt DESC,id DESC,kind DESC`,
  with kind+id identifying the actual source row. Later new rows ahead of
  the saved position do not displace the older continued history.

Existing product replies are not root ratings, and store rows remain separate
without an invented product/store reply relation. The existing actual stored
review content, verified marker and public buyer/seller context is unchanged.
No new access, moderation, review write, store-response or payment policy.

`scripts/qa/seller-review-archive-smoke.mjs` verified actual local handlers
on explicitly fresh disposable SQLite. **8/8** current: default/global counts,
actual older product/store via continuation, kind and exact refs, stable
mixed same-time numbered/keyset pages, new inserts ahead, full old combined
history once, empty/changed selection, unchanged actual review/reply content
and monetary facts. Prior seller reply/identity/root-only behavior6,
scoped TypeScript/ESLint passed. No live/public marketplace review or
external payment; the actual delivered fixture uses locally synthetic manual
reference. Standalone ordinary workflow QA, not general runner integration.
