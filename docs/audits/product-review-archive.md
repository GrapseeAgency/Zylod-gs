# Complete existing public product review archive and actual recorded filters

The product detail's legitimate newest-10 preview was being used as the entire
"view all" review history. In a disposable fixture with real ordinary delivered
and nonverified reviews (two actual locally uploaded PNG media references),
actual buyer and supplier replies, and distinct explicitly synthetic historical
cardinality rows, the genuine older media reviews were absent from the preview.
The existing dedicated product-review GET ignored requested verified/media
filters and had no stable keyset continuation. Existing historical malformed
media JSON could make the entire product preview and generic review read
return 500, or return a nonarray media value from the dedicated endpoint.
Baseline3 reproduced those real read problems without any live review.

The existing `GET /api/products/{id}/reviews` retains `data.reviews`,
`data.summary` and top-level `pagination`. It now matches all actual
top-level review rows **before** page hydration:
- `verified=true`: the actual stored verified marker; no retroactively
  guessed badge or different buyer/purchase.
- `withMedia=true`: at least one actual nonblank string reference in a
  recorded media array; this is not a guarantee of current file availability
  or MIME type. The existing upload supports photos/videos, so the filter
  describes recorded media, not an invented photo-type classification.
- Existing `rating=1..5` and `sortBy=newest|highest|lowest` remain composable.
  Existing default 10, explicit limit up to 100 and numbered page are
  supported. `pagination.hasMore,nextCursor` provide stable continuation,
  anchored to the same actual matching selection. Newest uses
  createdAt/id descending; highest/lowest add rating first with the same
  deterministic time/id ties. Newer rows ahead of an anchor do not displace
  the older continued selection.
- Summary always covers ALL actual top-level ratings of this product;
  matching `pagination.total` covers the selected filter only. Actual
  nested replies are hydrated with their selected root, never counted as
  ratings or selectable media-bearing roots.

The public PDP preview (still 10) and generic review read retain actual
stored media-reference strings using the same safe projection. Malformed,
nonarray and blank/nonstring legacy entries provide no identifiable media
references and no longer fail an otherwise real product/review read.
All original review rows, text, stored badges and raw media values remain
unchanged. No media is retrieved from an external service, invented,
moderated or recertified.

`scripts/qa/product-review-archive-smoke.mjs` uses real handlers over local
loopback and a freshly marked disposable SQLite database with the review-media
upload directory inside the fixture directory. Current **11/11** passed:
actual older verified/media/rating combination, genuine local uploaded bytes,
nested actual buyer and supplier replies, correct filtered/all counts,
malformed historical reference projections, stable all-sort cursor/numbered
pages, insertion before anchor, full oldest continuation, empty/changed
filter and read-only data. Prior baseline3 is reproducible with
`QA_EXPECT_OLD_REVIEW_ARCHIVE=1` against the pre-change app. Existing actual
ordinary delivered-review behavior10 and concurrent receipt/one-review3,
scoped TypeScript and ESLint also passed. Standalone ordinary QA, no general
launch-runner integration claim.
