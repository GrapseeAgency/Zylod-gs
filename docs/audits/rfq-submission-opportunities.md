# Finding RFQs which still accept supplier submissions

For a supplier, `GET /api/supplier/rfqs` with no status filter and `?status=accepting` select the same opportunity feed. A sourcing request remains in that feed after the first supplier submits: both stored **open** and **quoted** statuses allow further submissions until the deadline. A supplier can revisit their own pending sheet to submit a complete new revision. A supplier whose own sheet was decided, or who has conflicting historical sheets, does not get a false invitation to submit another one.

Exact linked products and catalog baskets are targeted to their actual current listing owner using the stored product or the persisted SKU identity. Unlinked sourcing requirements can be discovered by other suppliers; discovery alone does not assert equivalent goods, available stock or ability to fill a requirement. The normal quote write still validates exact SKU, variant, pack, quantity, stock and revision. Search, total and pagination are calculated *after* opportunity scoping. Read-only discovery never reserves stock, awards a bid, charges a buyer, or changes an RFQ's stored status.

Explicit `?status=open|quoted|awarded|closed|expired|all` continue to mean their historical status filters. An administrator's existing default remains the literal open view. The supplier's separate `?needsRevision=true` queue remains a work queue for actual pending buyer requests, not a list of unsigned new opportunities; an outstanding revision request can still be declined after the deadline.

Buyer and supplier request list/detail include `submissionWindow`:
- `open`: the stored open/quoted request is still within its optional submission deadline.
- `deadline_passed`: no new or revised supplier offers. This does **not** create an award expiry or close the stored RFQ.
- `request_finished`: the request's stored status no longer accepts submissions.

This describes the request's time/status window, not a guarantee that a particular seller may submit a valid sheet. An exact prior offer may still be awarded under the existing rules after the submission deadline; conversion still validates the actual awarded offer and inventory.

## Outstanding business decision

Does suspending or banning a supplier account also block **new purchases** from its otherwise approved listings, while leaving already-placed orders, fulfillment obligations, and historical records intact? The existing warehouse-directory rules do not answer this for all sale paths. No new account-wide sales rule was introduced here; catalog approval, active listings, variant identity, quantities, and stock continue to use the existing purchasing rules.

## Isolated verification

Run `node scripts/qa/rfq-opportunity-smoke.mjs` only against an explicitly disposable loopback marketplace with its own temporary SQLite database and administrator fixture. It verifies two suppliers, exact ownership, real acceptance after deadline and paginated counts. This standalone check does not run unrelated launch suites.
