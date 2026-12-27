# Find older buyer procurement requests

A 37-request fixture reproduced the original gap: with the buyer web's 30-row request, a search for an older exact RFQ returned the same 30 unfiltered rows. Numbered pages already existed, but the web did not load the next page or search the archive.

`GET /api/rfq?role=buyer&limit=30&q=...` now searches the owning buyer's requests before counting or paginating. A term matches an exact RFQ ID, exact converted order ID or number, or literal title text (including Bengali, percent and underscore characters). The existing RFQ status filter combines with search. Results use descending creation time and descending ID to break ties. Original item/quote, award and fulfillment fields remain available.

Numbered `page` remains supported. For Load more, reuse `pagination.nextCursor` in the `cursor` query parameter with the same search and status; stop when `hasMore` is false. Newer requests inserted meanwhile do not shift the remaining rows. Reset the cursor when changing search/status. A stale or mismatched continuation returns 400 and requires a fresh first page. Pagination describes the current matching data, not a frozen snapshot of future changes to the search or status of a request.

Eleven standalone checks in `scripts/qa/buyer-rfq-history-smoke.mjs` verified 37 owned requests, equal timestamps, older exact RFQ and order references, literal title and status filtering, no overlap/gaps when a 38th request arrived, truthful end/empty results and unchanged order/stock records. The seven existing fulfillment-projection checks and scoped TypeScript/ESLint passed. This is the backend contract; buyer browser controls are a separate change. No broad launch runner change or live transaction.
